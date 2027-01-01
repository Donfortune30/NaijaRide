import { Router } from "express";
import { z } from "zod";
import { pool } from "../db";
import { authenticate, requireRoles } from "../auth";

const router = Router();
router.use(authenticate);
router.use(requireRoles("admin", "support"));

const zoneSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional(),
  serviceTypes: z.array(z.enum(["ride", "haul"])).min(1).max(2),
  boundary: z.object({ type: z.enum(["Polygon", "MultiPolygon"]), coordinates: z.array(z.any()) })
});
const writeAudit = async (client: import("pg").PoolClient, req: import("express").Request, action: string, zoneId: string, metadata: Record<string, unknown>) => {
  if (!req.authUser) return;
  await client.query(
    `INSERT INTO audit_logs(actor_id,actor_role,action,entity_type,entity_id,metadata,ip_address,user_agent)
     VALUES($1,$2,$3,'service_zone',$4,$5::jsonb,$6,$7)`,
    [req.authUser.id, req.authUser.role, action, zoneId, JSON.stringify(metadata), req.ip || null, req.get("user-agent")?.slice(0, 500) ?? null]
  );
};

router.get("/", async (req, res, next) => {
  if (!pool) return res.status(503).json({ error: "Service-zone database unavailable" });
  const active = typeof req.query.active === "string" ? req.query.active : "all";
  if (!["all", "true", "false"].includes(active)) return res.status(400).json({ error: "Invalid active filter" });
  try {
    const result = await pool.query(
      `SELECT id,name,description,service_types,is_active,ST_AsGeoJSON(boundary)::json AS boundary,created_at,updated_at
       FROM service_zones WHERE ($1='all' OR is_active=$1::boolean)
       ORDER BY name ASC LIMIT 200`, [active]
    );
    return res.json({ zones: result.rows });
  } catch (error) { return next(error); }
});

router.post("/", requireRoles("admin"), async (req, res, next) => {
  const parsed = zoneSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid service zone", details: parsed.error.flatten() });
  if (!pool || !req.authUser) return res.status(503).json({ error: "Service-zone database unavailable" });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const value = parsed.data;
    const created = await client.query(
      `INSERT INTO service_zones(name,description,service_types,boundary,created_by,updated_by)
       VALUES($1,$2,$3,ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($4),4326)),$5,$5)
       RETURNING id,name,description,service_types,is_active,ST_AsGeoJSON(boundary)::json AS boundary,created_at,updated_at`,
      [value.name, value.description ?? null, value.serviceTypes, JSON.stringify(value.boundary), req.authUser.id]
    );
    const zone = created.rows[0];
    const valid = await client.query(
      `SELECT ST_IsValid(boundary) AS valid, NOT ST_IsEmpty(boundary) AS nonempty,
              ST_Intersects(boundary,ST_MakeEnvelope(2,4,15,14,4326)) AS in_nigeria
       FROM service_zones WHERE id=$1`, [zone.id]
    );
    if (!valid.rows[0].valid || !valid.rows[0].nonempty || !valid.rows[0].in_nigeria) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Draw a valid zone that overlaps Nigeria. Check the polygon coordinates." });
    }
    await writeAudit(client, req, "service_zone.created", zone.id, { name: zone.name, serviceTypes: zone.service_types });
    await client.query("COMMIT");
    return res.status(201).json({ zone });
  } catch (error: any) {
    await client.query("ROLLBACK");
    if (error?.code === "23505") return res.status(409).json({ error: "A service zone with this name already exists" });
    if (error?.code === "22023" || error?.code === "XX000" || error?.code === "23514") return res.status(400).json({ error: "Invalid GeoJSON polygon. Check the coordinates and try again." });
    return next(error);
  } finally { client.release(); }
});

router.patch("/:id", requireRoles("admin"), async (req, res, next) => {
  const parsed = z.object({
    name: z.string().trim().min(2).max(100).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    serviceTypes: z.array(z.enum(["ride", "haul"])).min(1).max(2).optional(),
    boundary: z.object({ type: z.enum(["Polygon", "MultiPolygon"]), coordinates: z.array(z.any()) }).optional(),
    isActive: z.boolean().optional()
  }).strict().safeParse(req.body);
  if (!parsed.success || !Object.keys(parsed.data ?? {}).length) return res.status(400).json({ error: "Provide valid service-zone fields to update" });
  if (!pool || !req.authUser) return res.status(503).json({ error: "Service-zone database unavailable" });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query("SELECT id,name,description,service_types,is_active FROM service_zones WHERE id=$1 FOR UPDATE", [req.params.id]);
    if (!current.rowCount) { await client.query("ROLLBACK"); return res.status(404).json({ error: "Service zone not found" }); }
    const v = parsed.data;
    const updated = await client.query(
      `UPDATE service_zones SET
        name=COALESCE($1,name), description=CASE WHEN $2::boolean THEN $3 ELSE description END,
        service_types=COALESCE($4,service_types),
        boundary=CASE WHEN $5::text IS NULL THEN boundary ELSE ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($5),4326)) END,
        is_active=COALESCE($6,is_active),updated_by=$7,updated_at=now()
       WHERE id=$8
       RETURNING id,name,description,service_types,is_active,ST_AsGeoJSON(boundary)::json AS boundary,created_at,updated_at`,
      [v.name ?? null, v.description !== undefined, v.description ?? null, v.serviceTypes ?? null,
       v.boundary ? JSON.stringify(v.boundary) : null, v.isActive ?? null, req.authUser.id, req.params.id]
    );
    const valid = await client.query(
      `SELECT ST_IsValid(boundary) AS valid,NOT ST_IsEmpty(boundary) AS nonempty,
              ST_Intersects(boundary,ST_MakeEnvelope(2,4,15,14,4326)) AS in_nigeria
       FROM service_zones WHERE id=$1`, [req.params.id]
    );
    if (!valid.rows[0].valid || !valid.rows[0].nonempty || !valid.rows[0].in_nigeria) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Draw a valid zone that overlaps Nigeria. Check the polygon coordinates." });
    }
    await writeAudit(client, req, "service_zone.updated", String(req.params.id), { before: current.rows[0], after: { name: updated.rows[0].name, serviceTypes: updated.rows[0].service_types, isActive: updated.rows[0].is_active } });
    await client.query("COMMIT");
    return res.json({ zone: updated.rows[0] });
  } catch (error: any) {
    await client.query("ROLLBACK");
    if (error?.code === "23505") return res.status(409).json({ error: "A service zone with this name already exists" });
    if (error?.code === "22023" || error?.code === "XX000") return res.status(400).json({ error: "Invalid GeoJSON polygon. Check the coordinates and try again." });
    return next(error);
  } finally { client.release(); }
});

router.delete("/:id", requireRoles("admin"), async (req, res, next) => {
  if (!pool || !req.authUser) return res.status(503).json({ error: "Service-zone database unavailable" });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const found = await client.query("SELECT id,name FROM service_zones WHERE id=$1 FOR UPDATE", [req.params.id]);
    if (!found.rowCount) { await client.query("ROLLBACK"); return res.status(404).json({ error: "Service zone not found" }); }
    await client.query("DELETE FROM service_zones WHERE id=$1", [req.params.id]);
    await writeAudit(client, req, "service_zone.deleted", String(req.params.id), { name: found.rows[0].name });
    await client.query("COMMIT");
    return res.json({ deleted: true, id: req.params.id });
  } catch (error) { await client.query("ROLLBACK"); return next(error); }
  finally { client.release(); }
});

export default router;
