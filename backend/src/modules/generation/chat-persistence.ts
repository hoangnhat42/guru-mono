import { eq, desc } from "drizzle-orm";
import { db } from "../../db";
import { chatSessions, messages, attachments } from "../../db/schema";
import { logger } from "../../lib/logger";

export interface MessageRecord {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
  model?: string;
  attachments?: AttachmentRecord[];
}

export interface AttachmentRecord {
  type: "image" | "document";
  data: string;
  name: string;
  mimeType: string;
  size: number;
}

export async function getOrCreateSession(containerId: string) {
  // Find existing session for this container
  const [existing] = await db
    .select()
    .from(chatSessions)
    .where(eq(chatSessions.projectId, containerId))
    .orderBy(desc(chatSessions.createdAt))
    .limit(1);

  if (existing) return existing;

  // Create new session
  const sessionId = `${containerId}-${Date.now()}`;
  const [session] = await db
    .insert(chatSessions)
    .values({
      id: sessionId,
      projectId: containerId,
      title: "New Chat",
    })
    .returning();

  logger.info({ sessionId, containerId }, "Created new chat session");
  return session;
}

export async function saveMessage(
  sessionId: string,
  msg: {
    id: string;
    role: string;
    content: string;
    model?: string;
    messageAttachments?: AttachmentRecord[];
  }
) {
  await db.insert(messages).values({
    id: msg.id,
    sessionId,
    role: msg.role,
    content: msg.content,
    model: msg.model,
  });

  if (msg.messageAttachments && msg.messageAttachments.length > 0) {
    await db.insert(attachments).values(
      msg.messageAttachments.map((att, i) => ({
        id: `${msg.id}-att-${i}`,
        messageId: msg.id,
        type: att.type,
        name: att.name,
        mimeType: att.mimeType,
        size: att.size,
        data: att.data,
      }))
    );
  }
}

export async function getSessionMessages(
  containerId: string
): Promise<MessageRecord[]> {
  const session = await getOrCreateSession(containerId);

  const rows = await db
    .select()
    .from(messages)
    .where(eq(messages.sessionId, session.id))
    .orderBy(messages.createdAt);

  return rows.map((row) => ({
    id: row.id,
    role: row.role as "user" | "assistant" | "system",
    content: row.content,
    timestamp: row.createdAt.toISOString(),
    model: row.model ?? undefined,
  }));
}

export async function updateMessageContent(messageId: string, content: string) {
  await db
    .update(messages)
    .set({ content })
    .where(eq(messages.id, messageId));
}
