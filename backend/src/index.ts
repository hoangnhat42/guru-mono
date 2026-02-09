import express from "express";
import OpenAI from "openai";
import { config } from "../config";
import chatRoutes from "./routes/chat";
import containerRoutes from "./routes/containers";

const app = express();

app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header(
    "Access-Control-Allow-Headers",
    "Origin, X-Requested-With, Content-Type, Accept, Authorization"
  );
  res.header("Access-Control-Max-Age", "0");

  if (req.method === "OPTIONS") {
    res.sendStatus(204);
  } else {
    next();
  }
});

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

app.get("/health/ai", async (_req, res) => {
  const openai = new OpenAI({
    apiKey: config.aiSdk.apiKey,
    baseURL: config.aiSdk.baseUrl || "https://api.openai.com/v1",
  });

  try {
    const startTime = Date.now();

    const stream = await openai.chat.completions.create({
      model: config.aiSdk.model,
      messages: [
        { role: "system", content: "You are a helpful assistant." },
        { role: "user", content: "Say hello in one word." },
      ],
      stream: true,
      temperature: config.aiSdk.temperature,
    });

    let content = "";
    let chunkCount = 0;
    let finishReason: string | null = null;
    const rawChunks: string[] = [];

    for await (const chunk of stream) {
      chunkCount++;
      const choice = chunk.choices[0];
      if (chunkCount <= 5) {
        rawChunks.push(JSON.stringify(chunk));
      }
      if (choice?.delta?.content) {
        content += choice.delta.content;
      }
      if (choice?.finish_reason) {
        finishReason = choice.finish_reason;
      }
    }

    const elapsed = Date.now() - startTime;

    res.json({
      success: content.length > 0,
      elapsed: `${elapsed}ms`,
      model: config.aiSdk.model,
      baseUrl: config.aiSdk.baseUrl,
      content,
      chunkCount,
      finishReason,
      rawChunks: rawChunks.slice(0, 3),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
      stack: error instanceof Error ? error.stack : undefined,
      model: config.aiSdk.model,
      baseUrl: config.aiSdk.baseUrl,
    });
  }
});

app.use("/containers", containerRoutes);
app.use("/chat", chatRoutes);

const PORT = process.env.PORT || 9933;
app.listen(PORT, () => {
  console.log(`Guru API running on port ${PORT}`);
});

export default app;
