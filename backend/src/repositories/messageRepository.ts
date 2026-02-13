import { eq, desc, lt, asc, sql } from "drizzle-orm";
import { db } from "../db";
import { messages, messageAttachments } from "../db/schema";

export type MessageRow = typeof messages.$inferSelect;
export type MessageAttachmentRow = typeof messageAttachments.$inferSelect;

export interface CreateMessageInput {
  chatSessionId: string;
  role: "user" | "assistant" | "system";
  content: string;
  tokenCount?: number;
  modelUsed?: string;
  durationMs?: number;
}

export interface CreateAttachmentInput {
  messageId: string;
  type: "image" | "document";
  name: string;
  mimeType: string;
  size: number;
  storagePath?: string;
}

export interface PaginationOptions {
  limit?: number;
  offset?: number;
  before?: Date;
}

export async function create(
  input: CreateMessageInput
): Promise<MessageRow> {
  const [message] = await db
    .insert(messages)
    .values({
      chatSessionId: input.chatSessionId,
      role: input.role,
      content: input.content,
      tokenCount: input.tokenCount,
      modelUsed: input.modelUsed,
      durationMs: input.durationMs,
    })
    .returning();

  if (!message) {
    throw new Error("Failed to create message");
  }

  return message;
}

export async function createWithAttachments(
  input: CreateMessageInput,
  attachments: Omit<CreateAttachmentInput, "messageId">[]
): Promise<{ message: MessageRow; attachments: MessageAttachmentRow[] }> {
  return await db.transaction(async (tx) => {
    const [message] = await tx
      .insert(messages)
      .values({
        chatSessionId: input.chatSessionId,
        role: input.role,
        content: input.content,
        tokenCount: input.tokenCount,
        modelUsed: input.modelUsed,
        durationMs: input.durationMs,
      })
      .returning();

    if (!message) {
      throw new Error("Failed to create message");
    }

    const createdAttachments: MessageAttachmentRow[] = [];

    if (attachments.length > 0) {
      const attachmentValues = attachments.map((a) => ({
        messageId: message.id,
        type: a.type,
        name: a.name,
        mimeType: a.mimeType,
        size: a.size,
        storagePath: a.storagePath,
      }));

      const inserted = await tx
        .insert(messageAttachments)
        .values(attachmentValues)
        .returning();

      createdAttachments.push(...inserted);
    }

    return { message, attachments: createdAttachments };
  });
}

export async function findBySessionId(
  sessionId: string,
  options: PaginationOptions = {}
): Promise<MessageRow[]> {
  const { limit = 100, offset = 0, before } = options;

  let query = db
    .select()
    .from(messages)
    .where(
      before
        ? sql`${messages.chatSessionId} = ${sessionId} AND ${messages.createdAt} < ${before}`
        : eq(messages.chatSessionId, sessionId)
    )
    .orderBy(asc(messages.createdAt))
    .limit(limit)
    .offset(offset);

  return query;
}

export async function findBySessionIdWithAttachments(
  sessionId: string,
  options: PaginationOptions = {}
): Promise<
  (MessageRow & { attachments: MessageAttachmentRow[] })[]
> {
  const msgs = await findBySessionId(sessionId, options);

  if (msgs.length === 0) return [];

  const messageIds = msgs.map((m) => m.id);
  const allAttachments = await db
    .select()
    .from(messageAttachments)
    .where(
      sql`${messageAttachments.messageId} IN (${sql.join(
        messageIds.map((id) => sql`${id}`),
        sql`, `
      )})`
    );

  const attachmentMap = new Map<string, MessageAttachmentRow[]>();
  for (const att of allAttachments) {
    const existing = attachmentMap.get(att.messageId) ?? [];
    existing.push(att);
    attachmentMap.set(att.messageId, existing);
  }

  return msgs.map((msg) => ({
    ...msg,
    attachments: attachmentMap.get(msg.id) ?? [],
  }));
}

export async function countBySessionId(
  sessionId: string
): Promise<number> {
  const [result] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(messages)
    .where(eq(messages.chatSessionId, sessionId));

  return result?.count ?? 0;
}

export async function findById(
  id: string
): Promise<MessageRow | undefined> {
  const [message] = await db
    .select()
    .from(messages)
    .where(eq(messages.id, id))
    .limit(1);

  return message;
}

export async function getAttachmentsByMessageId(
  messageId: string
): Promise<MessageAttachmentRow[]> {
  return db
    .select()
    .from(messageAttachments)
    .where(eq(messageAttachments.messageId, messageId));
}
