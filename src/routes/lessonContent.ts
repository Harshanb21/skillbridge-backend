import { Hono } from "hono";
// Import DynamoDB client
import { dynamoDocClient, LESSONS_TABLE } from "../services/aws";
import { GetCommand } from "@aws-sdk/lib-dynamodb";

const lessonContentRoutes = new Hono();

lessonContentRoutes.get("/:lessonId", async (c) => {
 const lessonId = c.req.param("lessonId");
 if (!lessonId) {
  return c.json({ error: "Missing lessonId parameter" }, 400);
 }

 try {
    // DynamoDB GetCommand replaces Firestore doc().get()
    const getCommand = new GetCommand({
        TableName: LESSONS_TABLE,
        Key: { id: lessonId } // Assuming 'id' is the Partition Key
    });
    
  const result = await dynamoDocClient.send(getCommand);
 	const lesson = result.Item;
    
 	if (!lesson) {
  	return c.json({ error: "Lesson not found" }, 404);
 	}
    
    // ... Filtering logic (remains the same) ...
 	if (lesson?.assessment?.questions) {
  	lesson.assessment.questions = lesson.assessment.questions.map(
    	(q: any) => {
     	const { explanation, correctAnswerId, ...rest } = q; // Remove secret data
     	return rest;
    	}
  	);
 	}
 	return c.json({ lessonId, ...lesson });
 } catch (error) {
    console.error("Failed to fetch lesson (DynamoDB error):", error);
 	return c.json(
   { error: "Failed to fetch lesson", details: String(error) },
   500
 	);
 }
});

export default lessonContentRoutes;