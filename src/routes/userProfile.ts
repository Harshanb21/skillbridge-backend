// src/routes/userProfile.ts

import { Hono } from "hono";
// FIX: Remove unused Firebase Admin Auth type import (Error 2307)
// import type { DecodedIdToken } from "firebase-admin/auth"; 
// Import rdsPool
import { rdsPool } from "../services/aws"; 
import { UserProfile } from "../types/models"; 

// FIX: Update Hono context to use the generic user object injected by the new middleware
const userProfileRoutes = new Hono<{ Variables: { user: { uid: string } } }>();

// GET /user-profile/:userId
userProfileRoutes.get("/", async (c) => {
 const user = c.get("user");
 const userId = user?.uid;
 if (!userId) {
  return c.json({ error: "Unauthorized: Missing user context" }, 401);
 }
 try {
    // SQL Query
    const query = `
        SELECT user_id, total_xp, completed_lessons, current_streak, last_activity_date
        FROM "UserProfiles"
        WHERE user_id = $1
    `;
  const result = await rdsPool.query(query, [userId]);
    
  if (result.rows.length === 0) {
   return c.json({ error: "User profile not found in RDS" }, 404);
  }
    
    // Map snake_case DB fields to camelCase TS model fields
    const profileData = result.rows[0];
    const profile: UserProfile = { 
        userId: profileData.user_id,
        totalXp: profileData.total_xp,
        completedLessons: profileData.completed_lessons,
        currentStreak: profileData.current_streak,
        lastActivityDate: profileData.last_activity_date,
    };
    
  return c.json(profile);
 } catch (error) {
  console.error("Failed to fetch user profile (RDS error):", error);
  return c.json(
   { error: "Failed to fetch user profile", details: String(error) },
   500
  );
 }
});

export default userProfileRoutes;