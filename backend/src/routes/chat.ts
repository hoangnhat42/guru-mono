import express from "express";
import * as llmService from "../services/llm";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";

const router = express.Router();

//@ts-ignore
router.post("/:containerId/messages", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;
  const { message, attachments = [], stream = false } = req.body;

  if (!message || typeof message !== "string") {
    return res.status(400).json({
      success: false,
      error: "Message is required",
    });
  }

  try {
    if (stream) {
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("X-Accel-Buffering", "no");

      // Send keepalive comments every 10s to prevent proxy/nginx timeout
      // SSE comments (lines starting with ':') are ignored by clients
      const keepaliveInterval = setInterval(() => {
        try {
          if (!res.writableEnded) {
            res.write(": keepalive\n\n");
          }
        } catch (_) {
          clearInterval(keepaliveInterval);
        }
      }, 10_000);

      try {
        const messageStream = llmService.sendMessageStream(
          containerId,
          message,
          attachments
        );

        for await (const chunk of messageStream) {
          res.write(`data: ${JSON.stringify(chunk)}\n\n`);
        }

        res.write("data: [DONE]\n\n");
      } finally {
        clearInterval(keepaliveInterval);
        res.end();
      }
    } else {
      const { userMessage, assistantMessage } = await llmService.sendMessage(
        containerId,
        message,
        attachments
      );

      res.json({
        success: true,
        userMessage,
        assistantMessage,
      });
    }
  } catch (error) {
    console.log(error);
    if (stream) {
      try {
        if (!res.writableEnded) {
          res.write(
            `data: ${JSON.stringify({
              type: "error",
              data: {
                error: error instanceof Error ? error.message : "Unknown error",
              },
            })}\n\n`
          );
          res.write("data: [DONE]\n\n");
          res.end();
        }
      } catch (_) {
        // Connection already closed
      }
    } else {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }
});

router.get("/:containerId/messages", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;
  const limit = parseInt(req.query.limit as string) || 100;
  const offset = parseInt(req.query.offset as string) || 0;

  try {
    const { messages, sessionId, total } =
      await llmService.getSessionMessages(containerId, { limit, offset });

    res.json({
      success: true,
      messages,
      sessionId,
      total,
      pagination: {
        limit,
        offset,
        hasMore: offset + messages.length < total,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

export default router;
