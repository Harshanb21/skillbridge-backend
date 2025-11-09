import { Hono } from "hono";
// Import DynamoDB client instead of firebase db
import { dynamoDocClient, TOPICS_TABLE } from "../services/aws";
import { ScanCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { v4 as uuidv4 } from 'uuid'; // Needed for generating new IDs

const topicsRoutes = new Hono();

// GET /topics → list all topics
topicsRoutes.get("/", async (c) => {
 try {
  // DynamoDB Scan operation replaces Firestore get()
  const scanResult = await dynamoDocClient.send(new ScanCommand({
    TableName: TOPICS_TABLE,
    // ProjectionExpression can be used to limit attributes if needed
  }));
    
    // Check for Items array
  const topics = (scanResult.Items || []).map((item) => ({ 
        id: item.id, 
        ...item // Spread all attributes (e.g., name, description)
    }));
    
  return c.json(topics);
 } catch (error) {
    console.error("Failed to fetch topics (DynamoDB error):", error);
    return c.json({ error: "Could not retrieve topic data" }, 500);
 }
});

// POST /topics → create new topic (if you want admin creation)
topicsRoutes.post("/", async (c) => {
 try {
  const data = await c.req.json();
  const newTopicId = uuidv4();
    
    // DynamoDB PutItem replaces Firestore add()
  await dynamoDocClient.send(new PutCommand({
        TableName: TOPICS_TABLE,
        Item: { id: newTopicId, ...data }
    }));
    
  return c.json({ id: newTopicId });
 } catch (error) {
    console.error("Failed to create topic (DynamoDB error):", error);
    return c.json({ error: "Could not create topic" }, 500);
 }
});

export default topicsRoutes;