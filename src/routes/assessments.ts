// src/routes/assessments.ts

import { Hono } from "hono";
import { GetCommand, UpdateCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
// FIX: Import rdsPool and the PoolClient type from aws.ts
import { rdsPool, dynamoDocClient, LESSONS_TABLE, PoolClient } from "../services/aws"; 
import {
 Lesson,
 UserProgress,
 UserProfile,
} from "../types/models";
import { v4 as uuidv4 } from 'uuid'; 
import { google } from "@ai-sdk/google"; 
import { generateText } from "ai";

type AssessmentContext = {
 Variables: {
  user: { uid: string };
 };
};

const assessmentRoutes = new Hono<AssessmentContext>();

assessmentRoutes.post("/:lessonId/submit", async (c) => {
 try {
  const user = c.get("user");
  if (!user) {
   return c.json({ error: "Unauthorized" }, 401);
  }

  const { lessonId } = c.req.param();
  const { answers } = await c.req.json<{
   answers: { questionId: string; selectedOptionId: string }[];
  }>();

  if (!answers || !Array.isArray(answers)) {
   return c.json({ error: "Invalid submission format" }, 400);
  }

    // 1. Fetch Lesson Data (from DynamoDB)
  const lessonResult = await dynamoDocClient.send(new GetCommand({
        TableName: LESSONS_TABLE,
        Key: { id: lessonId },
    }));
  const lesson = lessonResult.Item as Lesson;

  if (!lesson) {
   return c.json({ error: "Lesson not found" }, 404);
  }
  const { questions, passingScore } = lesson.assessment;
    
  // ... GRADING LOGIC ...
  let correctAnswers = 0;
  const weakTags = new Set<string>();
  const answerMap = new Map(questions.map((q) => [q.id, q]));
  answers.forEach((userAnswer) => {
   const question = answerMap.get(userAnswer.questionId);
   if (question) {
    if (question.correctAnswerId === userAnswer.selectedOptionId) {
     correctAnswers++;
    } else {
     question.tags.forEach((tag) => weakTags.add(tag));
    }
   }
  });
  const score = Math.round((correctAnswers / questions.length) * 100);

  // 2. Update the user's progress for this specific lesson attempt (RDS: UserProgress)
  const newAttempt = {
   timestamp: new Date().toISOString(), 
   score,
   answers,
  };
    
    const progressStatus = score >= passingScore ? "completed" : "requires_review";
    const updateProgressQuery = `
        INSERT INTO "UserProgress" (user_id, lesson_id, score, status, quiz_attempts)
        VALUES ($1, $2, $3, $4, $5::jsonb)
        ON CONFLICT (user_id, lesson_id) DO UPDATE SET
            score = $3,
            status = $4,
            quiz_attempts = "UserProgress".quiz_attempts || $5::jsonb
    `;
    const newAttemptArrayJson = JSON.stringify([newAttempt]);
    await rdsPool.query(updateProgressQuery, [
        user.uid,
        lessonId,
        score,
        progressStatus,
        newAttemptArrayJson
    ]);

  if (score >= passingScore) {
   let xpAwarded = 0;

   // --- 3. RDS TRANSACTION (Replacing Firestore Transaction) ---
   let client: PoolClient; 
   try {
        // FIX: Connect to the pool and assign the client
    client = await rdsPool.connect(); 
    await client.query('BEGIN'); 

        // Fetch UserProfile (RDS)
    const profileRes = await client.query('SELECT * FROM "UserProfiles" WHERE user_id = $1 FOR UPDATE', [user.uid]);
    const profileData = profileRes.rows[0];

        // Map snake_case DB fields to camelCase TS model fields
        const profile: UserProfile | null = profileData ? {
            userId: profileData.user_id,
            totalXp: profileData.total_xp,
            completedLessons: profileData.completed_lessons,
            currentStreak: profileData.current_streak,
            lastActivityDate: profileData.last_activity_date,
        } as UserProfile : null; 

    // --- 1. STREAK LOGIC ---
    const today = new Date();
    const todayStr = today.toISOString().split("T")[0]; 
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    const yesterdayStr = yesterday.toISOString().split("T")[0];

    let newStreak = 1; 
    const lastActivity = profile?.lastActivityDate; 

    if (lastActivity) {
     if (lastActivity === yesterdayStr) {
      newStreak = (profile.currentStreak || 0) + 1; 
     } else if (lastActivity === todayStr) {
      newStreak = profile.currentStreak || 1; 
     }
    }

    // --- 2. XP LOGIC ---
    const isFirstCompletion = !profile?.completedLessons?.includes(lessonId); 
    if (isFirstCompletion) {
     xpAwarded = lesson.xp;
    }

    // --- 3. DATABASE UPDATE (RDS) ---
    if (!profile) {
     // INSERT a new profile
     await client.query(`
                INSERT INTO "UserProfiles" (user_id, total_xp, completed_lessons, current_streak, last_activity_date)
                VALUES ($1, $2, $3::jsonb, $4, $5)
            `, [
                user.uid,
                xpAwarded,
                isFirstCompletion ? [lessonId] : [], 
                newStreak,
                todayStr,
            ]);
    } else {
     // Update the existing profile
     const completedLessonsArray = isFirstCompletion 
                ? [...(profile.completedLessons || []), lessonId] 
                : profile.completedLessons;
            
     await client.query(`
                UPDATE "UserProfiles" 
                SET 
                    total_xp = total_xp + $1, 
                    current_streak = $2, 
                    last_activity_date = $3, 
                    completed_lessons = $4::jsonb
                WHERE user_id = $5
            `, [
                xpAwarded,
                newStreak,
                todayStr,
                JSON.stringify(completedLessonsArray), 
                user.uid
            ]);
    }

    await client.query('COMMIT'); 

   } catch (txError) {
        if (client) { 
     await client.query('ROLLBACK'); 
        }
    throw txError; 
   } finally {
        if (client) { 
     client.release(); 
        }
   }

   // ... Next lesson logic and SNS TODO ...

   return c.json({
    status: "passed",
    score: score,
    xpEarned: xpAwarded,
    nextLessonId: "TBD_NEXT_LESSON_ID", 
   });
  } else {
   // ... Remedial lesson logic ...
   let remedialLesson = null;
   if (weakTags.size > 0) {
    const failedConcepts = Array.from(weakTags).join(", ");
    const prompt = `A user failed a quiz on these concepts: "${failedConcepts}". Generate one short, simple, beginner-level lesson...`;
    const model = google("gemini-1.5-flash");
    const { text } = await generateText({ model, prompt });
    remedialLesson = JSON.parse(text.replace(/```json|```/g, "").trim());
   }

   return c.json({
    status: "requires_review",
    score: score,
    remedialLesson: remedialLesson,
   });
  }
 } catch (error) {
  console.error("Error submitting assessment:", error);
  return c.json({ error: "An internal error occurred" }, 500);
 }
});

export default assessmentRoutes;