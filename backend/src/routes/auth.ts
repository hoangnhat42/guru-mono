import express from "express";
import * as authService from "../services/auth";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";

const router = express.Router();

router.post("/register", async (req, res) => {
  const { email, password, fullName } = req.body;

  if (!email || !password || !fullName) {
    res.status(400).json({
      error: { code: "VALIDATION", message: "email, password and fullName are required" },
    });
    return;
  }

  try {
    const result = await authService.register(email, password, fullName);

    if (result.error) {
      res.status(409).json({ error: result.error });
      return;
    }

    res.json({ data: {} });
  } catch (error) {
    res.status(500).json({
      error: {
        code: "INTERNAL",
        message: error instanceof Error ? error.message : "Unknown error",
      },
    });
  }
});

router.post("/login", async (req, res) => {
  const { email, passWord } = req.body;

  if (!email || !passWord) {
    res.status(400).json({
      error: { code: "VALIDATION", message: "email and passWord are required" },
    });
    return;
  }

  try {
    const result = await authService.login(email, passWord);

    if (result.error) {
      res.status(401).json({ error: result.error });
      return;
    }

    res.json({ data: result.data });
  } catch (error) {
    res.status(500).json({
      error: {
        code: "INTERNAL",
        message: error instanceof Error ? error.message : "Unknown error",
      },
    });
  }
});

router.post("/logout", async (_req, res) => {
  try {
    const result = await authService.logout();
    res.json({ data: result.data });
  } catch (error) {
    res.status(500).json({
      error: {
        code: "INTERNAL",
        message: error instanceof Error ? error.message : "Unknown error",
      },
    });
  }
});

router.post("/refresh", async (req, res) => {
  const { refreshToken } = req.body;

  if (!refreshToken) {
    res.status(400).json({
      error: { code: "VALIDATION", message: "refreshToken is required" },
    });
    return;
  }

  try {
    const result = await authService.refreshTokens(refreshToken);

    if (result.error) {
      res.status(401).json({ error: result.error });
      return;
    }

    res.json({ data: result.data });
  } catch (error) {
    res.status(500).json({
      error: {
        code: "INTERNAL",
        message: error instanceof Error ? error.message : "Unknown error",
      },
    });
  }
});

router.get(
  "/user/:userId",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    const { userId } = req.params;

    try {
      const result = await authService.getUser(userId);

      if (result.error) {
        res.status(404).json({ error: result.error });
        return;
      }

      res.json({ data: result.data });
    } catch (error) {
      res.status(500).json({
        error: {
          code: "INTERNAL",
          message: error instanceof Error ? error.message : "Unknown error",
        },
      });
    }
  }
);

router.post(
  "/update",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    const { id, email, fullName, phoneNumber, avatar, address } = req.body;

    if (!id || !email || !fullName) {
      res.status(400).json({
        error: { code: "VALIDATION", message: "id, email and fullName are required" },
      });
      return;
    }

    try {
      const result = await authService.updateUser({
        id,
        email,
        fullName,
        phoneNumber,
        avatar,
        address,
      });

      if (result.error) {
        res.status(404).json({ error: result.error });
        return;
      }

      res.json({ data: result.data });
    } catch (error) {
      res.status(500).json({
        error: {
          code: "INTERNAL",
          message: error instanceof Error ? error.message : "Unknown error",
        },
      });
    }
  }
);

export default router;
