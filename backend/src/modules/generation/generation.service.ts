import OpenAI from "openai";
import { env } from "../../config/env";
import { readFileSync } from "fs";
import { resolve, join } from "path";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { projects } from "../../db/schema";
import * as contextBuilder from "./context-builder";
import * as chatDb from "./chat-persistence";
import { logger } from "../../lib/logger";
import { parseOperations, hasOperations } from "./tag-parser";
import * as transaction from "../files/transaction";
import { touchProject } from "../projects/projects.service";

const PROMPTS_DIR = join(process.cwd(), "templates", "prompts");
const BASE_PROMPT = readFileSync(
  resolve(import.meta.dir, "../../utils/prompt.txt"),
  "utf-8"
);

function getPhasePrompt(phase: string): string {
  const phasePromptMap: Record<string, string> = {
    setup: "planning.txt",
    planning: "planning.txt",
    frontend: "frontend.txt",
    backend_confirm: "backend-proposal.txt",
    backend: "backend-generation.txt",
    complete: "frontend.txt", // fallback
  };

  const fileName = phasePromptMap[phase] || "planning.txt";
  let phaseInstructions = "";
  try {
    phaseInstructions = readFileSync(join(PROMPTS_DIR, fileName), "utf-8");
  } catch {
    // No phase-specific prompt — use base only
  }

  // Combine: base prompt (has dec-write format docs) + phase-specific instructions
  return `${BASE_PROMPT}\n\n## Phase-Specific Instructions\n\n${phaseInstructions}`;
}

async function getProjectPhase(projectId: string): Promise<string> {
  const [project] = await db
    .select({ phase: projects.phase })
    .from(projects)
    .where(eq(projects.id, projectId));
  const phase = project?.phase || "planning";
  // Auto-transition setup → planning on first interaction
  if (phase === "setup") {
    await db.update(projects).set({ phase: "planning" }).where(eq(projects.id, projectId));
    return "planning";
  }
  return phase;
}

const openai = new OpenAI({
  apiKey: env.AI_API_KEY,
  baseURL: env.AI_BASE_URL,
});

export interface Attachment {
  type: "image" | "document";
  data: string;
  name: string;
  mimeType: string;
  size: number;
}

type MessageContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

function buildMessageContent(
  message: string,
  messageAttachments: Attachment[] = []
): MessageContentPart[] {
  const content: MessageContentPart[] = [{ type: "text", text: message }];

  for (const att of messageAttachments) {
    if (att.type === "image") {
      content.push({
        type: "image_url",
        image_url: { url: `data:${att.mimeType};base64,${att.data}` },
      });
    } else if (att.type === "document") {
      const decoded = Buffer.from(att.data, "base64").toString("utf-8");
      content.push({
        type: "text",
        text: `\n\nDocument "${att.name}" content:\n${decoded}`,
      });
    }
  }

  return content;
}

async function buildSystemPrompt(
  containerId: string,
  activeFiles?: string[]
): Promise<string> {
  const phase = await getProjectPhase(containerId);
  const phasePrompt = getPhasePrompt(phase);

  const context = await contextBuilder.buildContext({
    containerId,
    activeFiles,
  });

  return `${phasePrompt}\n\n${context}`;
}

export async function getOrCreateChatSession(containerId: string) {
  const session = await chatDb.getOrCreateSession(containerId);
  const msgs = await chatDb.getSessionMessages(containerId);
  return {
    id: session.id,
    containerId,
    messages: msgs,
  };
}

export async function sendMessage(
  containerId: string,
  userMessage: string,
  attachments: Attachment[] = [],
  activeFiles?: string[]
): Promise<{
  userMessage: chatDb.MessageRecord;
  assistantMessage: chatDb.MessageRecord;
}> {
  const session = await chatDb.getOrCreateSession(containerId);

  const userMsgId = `user-${Date.now()}`;
  await chatDb.saveMessage(session.id, {
    id: userMsgId,
    role: "user",
    content: userMessage,
    messageAttachments: attachments.length > 0 ? attachments : undefined,
  });

  const allMessages = await chatDb.getSessionMessages(containerId);
  const systemPrompt = await buildSystemPrompt(containerId, activeFiles);

  const openaiMessages = [
    { role: "system" as const, content: systemPrompt },
    ...allMessages.map((msg) => ({
      role: msg.role as "user" | "assistant",
      content: msg.content,
    })),
  ];

  const completion = await openai.chat.completions.create({
    model: env.AI_MODEL,
    messages: openaiMessages,
  });

  const assistantContent =
    completion.choices[0]?.message?.content ||
    "Sorry, I could not generate a response.";

  const assistantMsgId = `assistant-${Date.now()}`;
  await chatDb.saveMessage(session.id, {
    id: assistantMsgId,
    role: "assistant",
    content: assistantContent,
    model: env.AI_MODEL,
  });

  // Track activity for resource cleanup
  touchProject(containerId).catch(() => {});

  const userMsg: chatDb.MessageRecord = {
    id: userMsgId,
    role: "user",
    content: userMessage,
    timestamp: new Date().toISOString(),
  };

  const assistantMsg: chatDb.MessageRecord = {
    id: assistantMsgId,
    role: "assistant",
    content: assistantContent,
    timestamp: new Date().toISOString(),
    model: env.AI_MODEL,
  };

  return { userMessage: userMsg, assistantMessage: assistantMsg };
}

export async function* sendMessageStream(
  containerId: string,
  userMessage: string,
  attachments: Attachment[] = [],
  activeFiles?: string[]
): AsyncGenerator<{ type: "user" | "assistant" | "done"; data: unknown }> {
  const session = await chatDb.getOrCreateSession(containerId);

  const userMsgId = `user-${Date.now()}`;
  await chatDb.saveMessage(session.id, {
    id: userMsgId,
    role: "user",
    content: userMessage,
    messageAttachments: attachments.length > 0 ? attachments : undefined,
  });

  const userMsg: chatDb.MessageRecord = {
    id: userMsgId,
    role: "user",
    content: userMessage,
    timestamp: new Date().toISOString(),
  };
  yield { type: "user", data: userMsg };

  const allMessages = await chatDb.getSessionMessages(containerId);
  const systemPrompt = await buildSystemPrompt(containerId, activeFiles);

  const openaiMessages = [
    { role: "system" as const, content: systemPrompt },
    ...allMessages.map((msg) => ({
      role: msg.role as "user" | "assistant",
      content: msg.content,
    })),
  ];

  const assistantId = `assistant-${Date.now()}`;
  let assistantContent = "";

  const stream = await openai.chat.completions.create({
    model: env.AI_MODEL,
    messages: openaiMessages,
    stream: true,
  });

  for await (const chunk of stream) {
    const delta = chunk.choices[0]?.delta;
    if (delta?.content) {
      assistantContent += delta.content;
      yield {
        type: "assistant",
        data: {
          id: assistantId,
          role: "assistant",
          content: assistantContent,
          timestamp: new Date().toISOString(),
        },
      };
    }
  }

  // Save final assistant message to DB
  await chatDb.saveMessage(session.id, {
    id: assistantId,
    role: "assistant",
    content: assistantContent,
    model: env.AI_MODEL,
  });

  // Track activity for resource cleanup
  touchProject(containerId).catch(() => {});

  yield {
    type: "done",
    data: {
      id: assistantId,
      role: "assistant",
      content: assistantContent,
      timestamp: new Date().toISOString(),
    },
  };
}

export async function executeFileOperations(
  containerId: string,
  messageId: string,
  assistantContent: string
): Promise<transaction.OperationResult[] | null> {
  if (!hasOperations(assistantContent)) return null;

  const ops = parseOperations(assistantContent);
  if (ops.length === 0) return null;

  logger.info(
    { containerId, messageId, opCount: ops.length },
    "Executing file operations from AI response"
  );

  const { results } = await transaction.executeOperations(
    containerId,
    messageId,
    ops
  );

  return results;
}
