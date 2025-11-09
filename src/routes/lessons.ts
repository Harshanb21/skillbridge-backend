import { Hono } from "hono";
// Import DynamoDB client
import { dynamoDocClient, LESSONS_TABLE } from "../services/aws";
import { QueryCommand } from "@aws-sdk/lib-dynamodb";

const lessonsRoutes = new Hono();

// GET /lessons/:topicId → all lessons in a topic
lessonsRoutes.get("/:topicId", async (c) => {
 const { topicId } = c.req.param();

 if (!topicId) {
  return c.json({ error: "A valid topicId is required" }, 400);
 }

 try {
    // DynamoDB Query replaces Firestore where().orderBy().get()
  const queryCommand = new QueryCommand({
        TableName: LESSONS_TABLE,
        IndexName: 'TopicOrderGSI', // CRITICAL: Use the GSI on {topicId, order}
        KeyConditionExpression: 'topicId = :tId',
        ExpressionAttributeValues: {
            ':tId': topicId,
        },
        // DynamoDB is automatically sorted by the Sort Key ('order') on the GSI
  });

  const result = await dynamoDocClient.send(queryCommand);

  if (!result.Items || result.Items.length === 0) {
   return c.json([]);
 	}
    
 	const lessons = result.Items as Array<any>;
    
    // ... Filtering logic (remains the same) ...
 	const publicLessons = lessons.map((lesson) => {
  	if (lesson.assessment?.questions) {
            // OMIT 'correctAnswerId' and 'explanation'
    	lesson.assessment.questions = lesson.assessment.questions.map((q: any) => {
                const { explanation, correctAnswerId, ...rest } = q;
                return rest;
            });
    }
   	return lesson;
 	});
    
 	return c.json(publicLessons);
 } catch (error) {
  console.error(`Failed to fetch lessons for topic ${topicId} (DynamoDB error):`, error);
  return c.json(
   { error: "Failed to retrieve lessons from the database" },
   500
  );
 }
});

export default lessonsRoutes;