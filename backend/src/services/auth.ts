import { eq } from "drizzle-orm";
import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import { db } from "../db";
import { users } from "../db/schema";

const JWT_SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET ?? "guru-local-dev-secret-change-in-production"
);
const ACCESS_TOKEN_EXPIRY = "7d";
const REFRESH_TOKEN_EXPIRY = "15d";

interface TokenPayload extends JWTPayload {
  user_id: string;
  email: string;
  full_name: string;
  type: "access" | "refresh";
}

interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phoneNumber: string | null;
  status: number;
  userType: number;
  avatar: string | null;
  address: string | null;
  createdAt: string;
  updatedAt: string;
}

interface Tokens {
  accessToken: string;
  refreshToken: string;
}

type UserRow = typeof users.$inferSelect;

function toAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    email: row.email ?? "",
    fullName: row.displayName,
    phoneNumber: row.phoneNumber,
    status: row.status,
    userType: row.userType,
    avatar: row.avatarUrl,
    address: row.address,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function generateTokens(user: AuthUser): Promise<Tokens> {
  const now = Math.floor(Date.now() / 1000);

  const accessToken = await new SignJWT({
    user_id: user.id,
    email: user.email,
    full_name: user.fullName,
    type: "access",
  } satisfies TokenPayload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(now)
    .setExpirationTime(ACCESS_TOKEN_EXPIRY)
    .sign(JWT_SECRET);

  const refreshToken = await new SignJWT({
    user_id: user.id,
    email: user.email,
    full_name: user.fullName,
    type: "refresh",
  } satisfies TokenPayload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(now)
    .setExpirationTime(REFRESH_TOKEN_EXPIRY)
    .sign(JWT_SECRET);

  return { accessToken, refreshToken };
}

export async function verifyToken(token: string): Promise<TokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);
    return payload as TokenPayload;
  } catch {
    return null;
  }
}

export async function register(
  email: string,
  password: string,
  fullName: string
): Promise<{ error?: { code: string; message: string } }> {
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (existing.length > 0) {
    return {
      error: { code: "ALREADY_EXISTS", message: "Email already registered" },
    };
  }

  const passwordHash = await Bun.password.hash(password, {
    algorithm: "bcrypt",
    cost: 10,
  });

  await db.insert(users).values({
    email,
    passwordHash,
    displayName: fullName,
  });

  return {};
}

export async function login(
  email: string,
  password: string
): Promise<{
  data?: { tokens: Tokens; user: AuthUser };
  error?: { code: string; message: string };
}> {
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (!row || !row.passwordHash) {
    return {
      error: { code: "INVALID_CREDENTIALS", message: "invalid credentials" },
    };
  }

  const valid = await Bun.password.verify(password, row.passwordHash);
  if (!valid) {
    return {
      error: { code: "INVALID_CREDENTIALS", message: "invalid credentials" },
    };
  }

  const user = toAuthUser(row);
  const tokens = await generateTokens(user);

  return { data: { tokens, user } };
}

export async function refreshTokens(
  refreshToken: string
): Promise<{
  data?: { tokens: Tokens };
  error?: { code: string; message: string };
}> {
  const payload = await verifyToken(refreshToken);

  if (!payload || payload.type !== "refresh") {
    return {
      error: { code: "UNAUTHENTICATED", message: "Invalid refresh token" },
    };
  }

  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.id, payload.user_id))
    .limit(1);

  if (!row) {
    return {
      error: { code: "UNAUTHENTICATED", message: "User not found" },
    };
  }

  const user = toAuthUser(row);
  const tokens = await generateTokens(user);

  return { data: { tokens } };
}

export async function getUser(
  userId: string
): Promise<{
  data?: AuthUser;
  error?: { code: string; message: string };
}> {
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!row) {
    return {
      error: { code: "NOT_FOUND", message: "User not found" },
    };
  }

  return { data: toAuthUser(row) };
}

export async function updateUser(
  payload: {
    id: string;
    email: string;
    fullName: string;
    phoneNumber?: string;
    avatar?: string;
    address?: string;
  }
): Promise<{
  data?: Record<string, never>;
  error?: { code: string; message: string };
}> {
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, payload.id))
    .limit(1);

  if (!row) {
    return {
      error: { code: "NOT_FOUND", message: "User not found" },
    };
  }

  await db
    .update(users)
    .set({
      displayName: payload.fullName,
      ...(payload.phoneNumber !== undefined && {
        phoneNumber: payload.phoneNumber,
      }),
      ...(payload.avatar !== undefined && { avatarUrl: payload.avatar }),
      ...(payload.address !== undefined && { address: payload.address }),
    })
    .where(eq(users.id, payload.id));

  return { data: {} };
}

export async function logout(): Promise<{
  data: { success: boolean; message: string };
}> {
  return { data: { success: true, message: "Logged out successfully" } };
}
