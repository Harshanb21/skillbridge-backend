// src/routes/generateLessons.ts
import { Hono } from "hono";
// Fix 1: Correct TransactWriteCommand name
import { GetCommand, QueryCommand, PutCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { dynamoDocClient, TOPICS_TABLE, LESSONS_TABLE } from "../services/aws";
// Fix 2: Install @ai-sdk/google
import { google } from "@ai-sdk/google"; 
import { generateText } from "ai";
// Fix 3: Install uuid and @types/uuid
import { v4 as uuidv4 } from 'uuid'; 

const generateRoutes = new Hono();

generateRoutes.post("/", async (c) => {
 const { topics } = await c.req.json<{ topics: string[] }>();
 if (!topics || !Array.isArray(topics)) {
  return c.json({ error: "topics[] required" }, 400);
 }

 const model = google("gemini-2.5-flash");
 const results: Record<string, any[]> = {};

 for (const topic of topics) {
  let topicId: string;
    
    try {
        // Query TOPICS_TABLE for topic name (requires GSI)
        const topicQuery = await dynamoDocClient.send(new QueryCommand({
            TableName: TOPICS_TABLE,
            IndexName: 'TopicNameIndex', 
            KeyConditionExpression: '#name = :name',
            ExpressionAttributeNames: { '#name': 'name' },
            ExpressionAttributeValues: { ':name': topic },
            Limit: 1
        }));
        
        if (topicQuery.Items && topicQuery.Items.length > 0) {
            topicId = topicQuery.Items[0].id;
        } else {
            // Create a new topic
            topicId = uuidv4();
            await dynamoDocClient.send(new PutCommand({
                TableName: TOPICS_TABLE,
                Item: { id: topicId, name: topic }
            }));
        }
    } catch (dbError) {
        console.error(`DB error for topic "${topic}":`, dbError);
        continue; 
    }

  // ... AI PROMPT ...
  const prompt = `You are an expert instructional designer. For the topic "${topic}", generate a JSON array of 3 unique, beginner-level lessons...`;

 	try {
  	const { text } = await generateText({ model, prompt, temperature: 0.4 });
  	const clean = text.replace(/```json|```/g, "").trim();
  	const lessons = JSON.parse(clean);

  	// 2. DynamoDB Transaction (Replacing Firestore Batch)
    	const transactItems = [];
  	const generatedLessons = [];

  	for (const [index, lesson] of lessons.entries()) {
    	const lessonId = uuidv4();
    	const lessonItem = {
     	id: lessonId,
     	...lesson,
     	topicId,
     	order: index + 1,
     	createdAt: new Date().toISOString(),
    	};
        
        	transactItems.push({
            	Put: {
                	TableName: LESSONS_TABLE,
                	Item: lessonItem,
            	}
        	});
        
    	generatedLessons.push({ id: lessonId, ...lesson });
   	}

  	// Fix 1: Use TransactWriteCommand
  	if (transactItems.length > 0) {
          await dynamoDocClient.send(new TransactWriteCommand({
              TransactItems: transactItems
          }));
      }
  	results[topic] = generatedLessons;

 	} catch (error) {
  	console.error(
    	`Failed to generate lessons for topic "${topic}". Error:`,
    	error
  	);
  	results[topic] = [];
 	}
 }

 return c.json({ status: "ok", results });
});

export default generateRoutes;