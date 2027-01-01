import express from "express";
import cors from "cors";
import helmet from "helmet";
import requests from "./routes/requests";
import auth from "./routes/auth";
import admin from "./routes/admin";
import vehicles from "./routes/vehicles";
import documents from "./routes/documents";
import pricing from "./routes/pricing";
import locations from "./routes/locations";
import incidents from "./routes/incidents";
import zones from "./routes/zones";
import audit from "./routes/audit";
import { pool } from "./db";

const app = express();
app.use(helmet());
app.use(cors({ origin: process.env.CORS_ORIGIN?.split(",") ?? true }));
app.use(express.json({ limit: "1mb" }));

// Capture successful write operations performed by authenticated operations staff.
// Event payloads deliberately exclude request bodies and credentials.
app.use((req, res, next) => {
  res.once("finish", () => {
    const actor = req.authUser;
    if (!pool || !actor || !["admin", "support"].includes(actor.role) ||
        !["POST", "PUT", "PATCH", "DELETE"].includes(req.method) ||
        res.statusCode < 200 || res.statusCode >= 300 ||
        req.path.startsWith("/v1/admin/zones")) return;
    const path = req.path.slice(0, 180);
    void pool.query(
      "INSERT INTO audit_logs(actor_id,actor_role,action,entity_type,entity_id,metadata,ip_address,user_agent) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8)",
      [actor.id, actor.role, req.method + " " + path, path.split("/").filter(Boolean)[1] ?? "operations",
       req.params?.id ?? null, JSON.stringify({ statusCode: res.statusCode }),
       req.ip || null, req.get("user-agent")?.slice(0, 500) ?? null]
    ).catch(error => console.error("Audit event write failed", error));
  });
  next();
});

// Liveness: confirms that the Node process is running.
app.get("/health", (_req, res) =>
  res.json({ status: "ok", service: "naijaride-api", version: "0.4.0" })
);

// Readiness: performs a read-only database round-trip without exposing credentials
// or database error details to callers.
app.get("/health/ready", async (_req, res) => {
  if (!pool) {
    return res.status(503).json({
      status: "not_ready",
      service: "naijaride-api",
      database: "not_configured"
    });
  }

  try {
    await pool.query("SELECT 1");
    return res.json({
      status: "ready",
      service: "naijaride-api",
      database: "connected"
    });
  } catch (error) {
    console.error("Database readiness check failed", error);
    return res.status(503).json({
      status: "not_ready",
      service: "naijaride-api",
      database: "unavailable"
    });
  }
});

app.use("/v1/auth", auth);
app.use("/v1/admin", admin);
app.use("/v1/vehicles", vehicles);
app.use("/v1/pricing", pricing);
app.use("/v1/locations", locations);
app.use(
  "/v1/vehicle-documents",
  (req, res, next) => {
    if (req.method !== "PUT") return next();
    return express.raw({
      type: ["image/jpeg", "image/png", "application/pdf"],
      limit: "8mb"
    })(req, res, next);
  },
  documents
);
app.use("/v1/requests", requests);
app.use("/v1/incidents", incidents);
app.use("/v1/admin/zones", zones);
app.use("/v1/admin/audit-log", audit);

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("Unhandled API error", err);
  return res.status(500).json({ error: "Internal server error" });
});
app.use((_req, res) => res.status(404).json({ error: "Not found" }));

export { app };
