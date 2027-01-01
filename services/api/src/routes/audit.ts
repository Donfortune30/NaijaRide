import { Router } from "express";
import { z } from "zod";
import { pool } from "../db";
import { authenticate, requireRoles } from "../auth";

const router = Router();
router.use(authenticate);
router.use(requireRoles("admin", "support"));

router.get("/", async (req, res, next) => {
  const parsed = z.object({
    q: z.string().trim().max(120).optional(),
    action: z.string().trim().max(120).optional(),
    entityType: z.string().trim().max(80).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).max(10000).default(0)
  }).safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: "Invalid audit filters" });
  if (!pool) return res.status(503).json({ error: "Audit log is unavailable" });
  try {
    const v = parsed.data;
    const [rows, count] = await Promise.all([
      pool.query(
        `SELECT a.id,a.actor_id,a.actor_role,a.action,a.entity_type,a.entity_id,a.metadata,a.ip_address,a.user_agent,a.created_at,
                u.full_name AS actor_name
         FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id
         WHERE ($1::text IS NULL OR a.action ILIKE '%'||$1||'%')
           AND ($2::text IS NULL OR a.entity_type=$2)
           AND ($3::text IS NULL OR COALESCE(u.full_name,'') ILIKE '%'||$3||'%' OR a.entity_id ILIKE '%'||$3||'%')
         ORDER BY a.created_at DESC LIMIT $4 OFFSET $5`,
        [v.action ?? null, v.entityType ?? null, v.q ?? null, v.limit, v.offset]
      ),
      pool.query(
        `SELECT count(*)::int AS total FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id
         WHERE ($1::text IS NULL OR a.action ILIKE '%'||$1||'%')
           AND ($2::text IS NULL OR a.entity_type=$2)
           AND ($3::text IS NULL OR COALESCE(u.full_name,'') ILIKE '%'||$3||'%' OR a.entity_id ILIKE '%'||$3||'%')`,
        [v.action ?? null, v.entityType ?? null, v.q ?? null]
      )
    ]);
    return res.json({ entries: rows.rows, total: count.rows[0].total, limit: v.limit, offset: v.offset });
  } catch (error) { return next(error); }
});

export default router;
