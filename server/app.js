import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import { ZodError } from "zod";
import { Invalid } from "../shared/ledger.js";
import { authenticate, protect, logout } from "./auth.js";
import * as controller from "./controllers.js";
export function createApp(origin) {
  const app = express();
  app.locals.emit = () => {};
  if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);
  app.use(
    helmet(),
    cors({ origin, credentials: true }),
    cookieParser(),
    rateLimit({ windowMs: 60000, limit: 180 }),
  );
  app.use(
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (
        req.method !== "GET" &&
        (req.headers.origin !== origin || !req.is("application/json"))
      )
        return res
          .status(403)
          .json({ error: "Origin or content type rejected" });
      next();
    },
    express.json({ limit: "1mb" }),
  );
  app.get("/health", (_, res) => res.json({ ok: true }));
  app.post(
    ["/api/login", "/api/register"],
    rateLimit({ limit: 10, windowMs: 600000 }),
    authenticate,
  );
  app.get("/api/access", (_, res) =>
    res.json({ registration: process.env.REGISTRATION === "true" }),
  );
  app.use("/api", protect);
  app.post("/api/logout", logout);
  app.get("/api/book", controller.dashboard);
  app.post("/api/book", controller.save);
  app.get("/api/instruments", controller.search);
  app.get(
    "/api/candles",
    rateLimit({ limit: 20, windowMs: 60000 }),
    controller.candles,
  );
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof ZodError)
      return res.status(422).json({ error: err.issues[0].message });
    if (err instanceof Invalid)
      return res.status(422).json({ error: err.message });
    if (err.code === 11000)
      return res.status(409).json({ error: "Already registered" });
    if (err.type === "entity.parse.failed")
      return res.status(400).json({ error: "Invalid JSON" });
    res
      .status(500)
      .json({ error: "Request failed. Check service availability." });
  });
  return app;
}
