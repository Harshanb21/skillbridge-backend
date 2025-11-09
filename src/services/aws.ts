// src/services/aws.ts
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";

// --- Dynamically import pg (solves TS2306 under Bun) ---
const pg = await import("pg"); // ✅ dynamic import works in Bun
const { Pool } = pg;

// ✅ Define type manually from the dynamic import
export type PoolClient = InstanceType<typeof Pool> extends { connect: () => Promise<infer C> }
  ? C
  : never;

// --- DynamoDB ---
const dynamoClient = new DynamoDBClient({});
export const dynamoDocClient = DynamoDBDocumentClient.from(dynamoClient);
export const LESSONS_TABLE =
  process.env.DYNAMODB_LESSONS_TABLE || "SkillBridge_Lessons";
export const TOPICS_TABLE =
  process.env.DYNAMODB_TOPICS_TABLE || "SkillBridge_Topics";

// --- Amazon RDS ---
export const rdsPool = new Pool({
  user: process.env.RDS_USER,
  host: process.env.RDS_HOST,
  database: process.env.RDS_DATABASE,
  password: process.env.RDS_PASSWORD,
  port: 5432,
});

// --- S3 ---
export const s3Client = new S3Client({});
export const S3_BUCKET_NAME =
  process.env.S3_BUCKET_NAME || "skillbridge-lesson-assets";
