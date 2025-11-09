// src/middleware/auth.ts

import { Context, Next } from 'hono';
// Fix: 'jose' module import requires installation: npm install jose
import { jwtVerify, createRemoteJWKSet } from 'jose'; 

// Configuration for your Cognito User Pool
const COGNITO_REGION = process.env.COGNITO_REGION || 'ap-south-1';
const COGNITO_USER_POOL_ID = process.env.COGNITO_USER_POOL_ID || 'ap-south-1_T5BSxKHpq';

const JWKS = createRemoteJWKSet(
  new URL(`https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_T5BSxKHpq/.well-known/jwks.json`)
);

export const cognitoAuthMiddleware = async (c: Context, next: Next) => {
    try {
        const authHeader = c.req.header('Authorization');
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return c.json({ error: 'Authorization header missing or malformed' }, 401);
        }

        const token = authHeader.split(' ')[1];

        // 1. Verify the JWT signature against the Cognito JWKS
        const { payload } = await jwtVerify(token, JWKS, {
            issuer: `https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_T5BSxKHpq`,
        });

        // 2. Inject the user ID (Cognito 'sub' claim) into the Hono context
        const userId = payload.sub as string;
        if (!userId) {
            return c.json({ error: 'Token is missing user ID (sub claim)' }, 401);
        }

        c.set('user', { uid: userId }); 

        await next();
    } catch (error) {
        console.error("Cognito Token Validation Failed:", error);
        return c.json({ error: 'Invalid or expired token' }, 401);
    }
};