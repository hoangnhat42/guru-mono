import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import * as generationService from "./generation.service";
import { generationParamsSchema, sendMessageBodySchema } from "./generation.schema";
import { logger } from "../../lib/logger";
import { queueBuild } from "../projects/build-worker";
import { invalidateProjectCache } from "../projects/shared-runtime";

export const generationRoutes = new Hono()
  .post(
    "/:containerId/messages",
    zValidator("param", generationParamsSchema),
    zValidator("json", sendMessageBodySchema),
    async (c) => {
      const { containerId } = c.req.valid("param");
      const { message, attachments, stream, activeFiles } = c.req.valid("json");

      if (stream) {
        // Use raw streaming format compatible with current frontend
        c.header("Content-Type", "text/event-stream");
        c.header("Cache-Control", "no-cache");
        c.header("Connection", "keep-alive");

        return c.body(
          new ReadableStream({
            async start(controller) {
              const encoder = new TextEncoder();
              try {
                const messageStream = generationService.sendMessageStream(
                  containerId,
                  message,
                  attachments,
                  activeFiles
                );

                let lastAssistantContent = "";
                let lastAssistantId = "";

                for await (const chunk of messageStream) {
                  controller.enqueue(
                    encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`)
                  );

                  // Track assistant content for file ops
                  if (chunk.type === "assistant" || chunk.type === "done") {
                    const data = chunk.data as { id: string; content: string };
                    lastAssistantContent = data.content;
                    lastAssistantId = data.id;
                  }
                }

                // Execute file operations server-side
                if (lastAssistantContent && lastAssistantId) {
                  const opResults = await generationService.executeFileOperations(
                    containerId,
                    lastAssistantId,
                    lastAssistantContent
                  );

                  if (opResults) {
                    controller.enqueue(
                      encoder.encode(
                        `data: ${JSON.stringify({
                          type: "file_operations",
                          data: { operations: opResults, canUndo: opResults.every(r => r.status === "success") },
                        })}\n\n`
                      )
                    );
                  }

                  // Auto-rebuild preview after AI changes files
                  if (opResults && opResults.some(r => r.status === "success")) {
                    queueBuild(containerId).catch((err) =>
                      logger.error({ err }, "Auto-rebuild failed")
                    );

                    // Invalidate shared runtime cache if backend files changed
                    invalidateProjectCache(containerId);

                    // Auto-create version after AI changes files
                    import("../../modules/projects/version.service").then(({ createVersion }) => {
                      createVersion(containerId, undefined, lastAssistantId).catch((err) =>
                        logger.error({ err }, "Auto-version failed")
                      );
                    });
                  }
                }

                controller.enqueue(encoder.encode("data: [DONE]\n\n"));
              } catch (err) {
                logger.error({ err, containerId }, "Stream generation failed");
                controller.enqueue(
                  encoder.encode(
                    `data: ${JSON.stringify({
                      type: "error",
                      data: {
                        error: err instanceof Error ? err.message : "Unknown error",
                      },
                    })}\n\n`
                  )
                );
              } finally {
                controller.close();
              }
            },
          })
        );
      }

      const result = await generationService.sendMessage(
        containerId,
        message,
        attachments,
        activeFiles
      );

      return c.json({
        success: true,
        userMessage: result.userMessage,
        assistantMessage: result.assistantMessage,
      });
    }
  )

  .get(
    "/:containerId/messages",
    zValidator("param", generationParamsSchema),
    async (c) => {
      const { containerId } = c.req.valid("param");
      const session = await generationService.getOrCreateChatSession(containerId);
      return c.json({
        success: true,
        messages: session.messages,
        sessionId: session.id,
      });
    }
  );
