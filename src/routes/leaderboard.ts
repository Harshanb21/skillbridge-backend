// src/routes/leaderboard.ts

import { Hono } from "hono";
import { rdsPool } from "../services/aws"; 

const leaderboardRoutes = new Hono();

// GET /leaderboard -> returns the top 20 users
leaderboardRoutes.get("/", async (c) => {
 try {
  const limit = 20;

  const query = `
      SELECT user_id, total_xp
      FROM "UserProfiles"
      ORDER BY total_xp DESC
      LIMIT $1;
    `;
    
  const usersResult = await rdsPool.query(query, [limit]);

  if (usersResult.rows.length === 0) {
   return c.json([]);
  }

  // FIX: Explicitly type 'index' to resolve implicit 'any' error
  const leaderboard = usersResult.rows.map((row: { user_id: string; total_xp: number }, index: number) => {
   return {
    rank: index + 1,
    uid: row.user_id, 
    xp: row.total_xp, 
   };
  });

  return c.json(leaderboard);
 } catch (error) {
  console.error("Failed to fetch leaderboard (RDS error):", error);
  return c.json({ error: "Could not retrieve leaderboard data" }, 500);
 }
});

export default leaderboardRoutes;