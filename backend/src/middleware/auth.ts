import type { Request, Response, NextFunction } from "express";
import { verifyToken } from "../services/auth";

export interface AuthenticatedRequest extends Request {
  userId?: string;
  userEmail?: string;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    res.status(401).json({
      error: { code: "UNAUTHENTICATED", message: "Missing authorization token" },
    });
    return;
  }

  const token = authHeader.slice(7);
  const payload = await verifyToken(token);

  if (!payload || payload.type !== "access") {
    res.status(401).json({
      error: { code: "UNAUTHENTICATED", message: "Invalid or expired token" },
    });
    return;
  }

  req.userId = payload.user_id;
  req.userEmail = payload.email;
  next();
}
