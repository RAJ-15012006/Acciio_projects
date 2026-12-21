import { NextRequest } from "next/server";
import { extractBearerOrCookieToken, verifyAuthToken } from "./auth";
import { db } from "./db";
import { User } from "./types";

export async function authenticateRequest(req: Request | NextRequest): Promise<User | null> {
  const token = extractBearerOrCookieToken(req);
  if (!token) return null;
  const payload = verifyAuthToken(token);
  if (!payload) return null;
  return db.getUserById(payload.uid);
}
