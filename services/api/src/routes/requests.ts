import { Router } from "express";
import { z } from "zod";
import { pool } from "../db";
import { authenticate, requireActive, requireRoles } from "../auth";
import { calculateFare } from "../pricing";

const router = Router();
router.use(authenticate);

const createSchema = z.object({
  service: z.enum(["ride", "haul"]),
  pickupLabel: z.string().trim().min(3).max(240),
  destinationLabel: z.string().trim().min(3).max(240),
  pickupLat: z.number().min(-90).max(90),
  pickupLng: z.number().min(-180).max(180),
  destinationLat: z.number().min(-90).max(90),
  destinationLng: z.number().min(-180).max(180),
  vehicleCategory: z.enum(["van","pickup","truck","flatbed"]).optional(),
  notes: z.string().trim().max(1000).optional(),
  scheduledAt: z.string().datetime().optional()
});
const statusSchema = z.object({ status: z.enum(["arriving", "in_progress", "completed"]) });

function unavailable(res: import("express").Response) {
  return res.status(503).json({ error: "Request service is temporarily unavailable" });
}

router.post("/", requireRoles("customer"), async (req, res, next) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid request", details: parsed.error.flatten() });
  if (!pool || !req.authUser) return unavailable(res);
  const value = parsed.data;
  if (value.service === "haul" && !value.vehicleCategory) return res.status(400).json({ error: "Choose a haulage vehicle category" });
  if (value.scheduledAt && new Date(value.scheduledAt).getTime() <= Date.now()) {
    return res.status(400).json({ error: "Scheduled time must be in the future" });
  }
  const coverage = await pool.query(
    `SELECT
       EXISTS(SELECT 1 FROM service_zones WHERE is_active=true AND $1=ANY(service_types)) AS configured,
       EXISTS(
         SELECT 1 FROM service_zones
         WHERE is_active=true AND $1=ANY(service_types)
           AND ST_Covers(boundary,ST_SetSRID(ST_MakePoint($2,$3),4326))
           AND ST_Covers(boundary,ST_SetSRID(ST_MakePoint($4,$5),4326))
       ) AS covered`,
    [value.service,value.pickupLng,value.pickupLat,value.destinationLng,value.destinationLat]
  );
  if (coverage.rows[0]?.configured && !coverage.rows[0]?.covered) {
    return res.status(422).json({ error: "Pickup and destination must both be inside an active NaijaRide service zone for this service." });
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const fareQuote = await calculateFare(client, value.service, value.service === "ride" ? "standard" : (value.vehicleCategory ?? ""), value.pickupLat, value.pickupLng, value.destinationLat, value.destinationLng);
    const created = await client.query(
      `INSERT INTO service_requests
        (customer_id,service_type,status,pickup_label,destination_label,pickup_lat,pickup_lng,
         destination_lat,destination_lng,vehicle_category,notes,scheduled_at,estimated_fare_kobo,currency)
       VALUES ($1,$2,'requested',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'NGN')
       RETURNING id,service_type,status,pickup_label,destination_label,vehicle_category,scheduled_at,estimated_fare_kobo,currency,created_at`,
      [req.authUser.id, value.service, value.pickupLabel, value.destinationLabel,
       value.pickupLat, value.pickupLng, value.destinationLat, value.destinationLng,
       value.vehicleCategory ?? null, value.notes ?? null, value.scheduledAt ?? null, fareQuote?.fareKobo ?? null]
    );
    const request = created.rows[0];
    await client.query(
      "INSERT INTO service_request_events(request_id,actor_id,from_status,to_status,note) VALUES($1,$2,NULL,'requested',$3)",
      [request.id, req.authUser.id, "Request created"]
    );
    await client.query("COMMIT");
    return res.status(201).json({ request });
  } catch (error) {
    await client.query("ROLLBACK");
    return next(error);
  } finally {
    client.release();
  }
});

// Drivers and hauliers see only jobs for their role, and only after a vehicle is approved.
router.get("/available", requireRoles("driver", "haulier"), async (req, res, next) => {
  if (!pool || !req.authUser) return unavailable(res);
  try {
    const service = req.authUser.role === "driver" ? "ride" : "haul";
    const vehicle = await pool.query(
      "SELECT 1 FROM vehicles WHERE owner_id=$1 AND verification_status='approved' LIMIT 1",
      [req.authUser.id]
    );
    if (!vehicle.rowCount) return res.status(403).json({ error: "An approved vehicle is required before accepting jobs" });
    const result = await pool.query(
      `SELECT id,service_type,status,pickup_label,destination_label,pickup_lat,pickup_lng,
              destination_lat,destination_lng,vehicle_category,estimated_fare_kobo,currency,scheduled_at,created_at
       FROM service_requests
       WHERE service_type=$1
         AND (status='requested' OR (assigned_driver_id=$2 AND status IN ('driver_assigned','arriving','in_progress')))
       ORDER BY CASE WHEN assigned_driver_id=$2 THEN 0 ELSE 1 END,
                scheduled_at NULLS FIRST,created_at ASC LIMIT 50`,
      [service, req.authUser.id]
    );
    return res.json({ requests: result.rows });
  } catch (error) {
    return next(error);
  }
});

router.post("/:id/accept", requireRoles("driver", "haulier"), async (req, res, next) => {
  if (!pool || !req.authUser) return unavailable(res);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const service = req.authUser.role === "driver" ? "ride" : "haul";
    const vehicle = await client.query(
      "SELECT id FROM vehicles WHERE owner_id=$1 AND verification_status='approved' LIMIT 1",
      [req.authUser.id]
    );
    if (!vehicle.rowCount) {
      await client.query("ROLLBACK");
      return res.status(403).json({ error: "An approved vehicle is required before accepting jobs" });
    }
    const accepted = await client.query(
      `UPDATE service_requests SET assigned_driver_id=$1,status='driver_assigned',updated_at=now()
       WHERE id=$2 AND service_type=$3 AND status='requested'
       RETURNING id,service_type,status,pickup_label,destination_label,scheduled_at`,
      [req.authUser.id, req.params.id, service]
    );
    if (!accepted.rowCount) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "This request is no longer available" });
    }
    await client.query(
      "INSERT INTO service_request_events(request_id,actor_id,from_status,to_status,note) VALUES($1,$2,'requested','driver_assigned','Accepted by an approved service partner')",
      [req.params.id, req.authUser.id]
    );
    await client.query("COMMIT");
    return res.json({ request: accepted.rows[0] });
  } catch (error) {
    await client.query("ROLLBACK");
    return next(error);
  } finally {
    client.release();
  }
});

router.patch("/:id/status", requireRoles("driver", "haulier", "admin", "support"), async (req, res, next) => {
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid trip status" });
  if (!pool || !req.authUser) return unavailable(res);
  const transitions: Record<string, string> = {
    driver_assigned: "arriving",
    arriving: "in_progress",
    in_progress: "completed"
  };
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query(
      "SELECT assigned_driver_id,status FROM service_requests WHERE id=$1 FOR UPDATE",
      [req.params.id]
    );
    if (!current.rowCount) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Request not found" });
    }
    const item = current.rows[0];
    const isOperations = ["admin", "support"].includes(req.authUser.role);
    if (!isOperations && item.assigned_driver_id !== req.authUser.id) {
      await client.query("ROLLBACK");
      return res.status(403).json({ error: "Only the assigned service partner can update this trip" });
    }
    if (transitions[item.status] !== parsed.data.status) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "That trip status transition is not allowed", currentStatus: item.status });
    }
    const updated = await client.query(
      "UPDATE service_requests SET status=$1,updated_at=now() WHERE id=$2 RETURNING id,status,updated_at",
      [parsed.data.status, req.params.id]
    );
    await client.query(
      "INSERT INTO service_request_events(request_id,actor_id,from_status,to_status,note) VALUES($1,$2,$3,$4,$5)",
      [req.params.id, req.authUser.id, item.status, parsed.data.status, "Trip status updated"]
    );
    await client.query("COMMIT");
    return res.json({ request: updated.rows[0] });
  } catch (error) {
    await client.query("ROLLBACK");
    return next(error);
  } finally {
    client.release();
  }
});

router.post("/:id/cancel", requireRoles("customer"), async (req, res, next) => {
  if (!pool || !req.authUser) return unavailable(res);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const cancelled = await client.query(
      `UPDATE service_requests SET status='cancelled',updated_at=now()
       WHERE id=$1 AND customer_id=$2 AND status='requested'
       RETURNING id,status,updated_at`,
      [req.params.id, req.authUser.id]
    );
    if (!cancelled.rowCount) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "This request cannot be cancelled. It may already be assigned or completed." });
    }
    await client.query(
      "INSERT INTO service_request_events(request_id,actor_id,from_status,to_status,note) VALUES($1,$2,'requested','cancelled','Cancelled by customer')",
      [req.params.id, req.authUser.id]
    );
    await client.query("COMMIT");
    return res.json({ request: cancelled.rows[0] });
  } catch (error) {
    await client.query("ROLLBACK");
    return next(error);
  } finally {
    client.release();
  }
});

const locationSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  accuracyM: z.number().finite().min(0).max(10000).optional(),
  headingDeg: z.number().finite().min(0).max(360).optional(),
  speedMps: z.number().finite().min(0).max(150).optional()
});

// Only the assigned driver/haulier may publish location for an active trip.
// A single upserted row per request keeps the live-location store bounded.
router.put("/:id/location", requireRoles("driver", "haulier"), async (req, res, next) => {
  const parsed = locationSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid location", details: parsed.error.flatten() });
  if (!pool || !req.authUser) return unavailable(res);
  try {
    const result = await pool.query(
      `INSERT INTO trip_live_locations
        (request_id,driver_id,latitude,longitude,accuracy_m,heading_deg,speed_mps,recorded_at,updated_at)
       SELECT r.id,$2,$3,$4,$5,$6,$7,now(),now()
       FROM service_requests r
       WHERE r.id=$1 AND r.assigned_driver_id=$2
         AND r.status IN ('driver_assigned','arriving','in_progress')
       ON CONFLICT (request_id) DO UPDATE SET
         driver_id=EXCLUDED.driver_id,latitude=EXCLUDED.latitude,longitude=EXCLUDED.longitude,
         accuracy_m=EXCLUDED.accuracy_m,heading_deg=EXCLUDED.heading_deg,
         speed_mps=EXCLUDED.speed_mps,recorded_at=now(),updated_at=now()
       RETURNING request_id,latitude,longitude,accuracy_m,heading_deg,speed_mps,recorded_at`,
      [req.params.id, req.authUser.id, parsed.data.latitude, parsed.data.longitude,
       parsed.data.accuracyM ?? null, parsed.data.headingDeg ?? null, parsed.data.speedMps ?? null]
    );
    if (!result.rowCount) return res.status(409).json({ error: "Only the assigned partner can share location during an active trip" });
    return res.json({ location: result.rows[0] });
  } catch (error) {
    return next(error);
  }
});

// Customer and assigned partner can read the latest location; operations can
// inspect it for support and safety. Stale coordinates are returned with their
// timestamp so clients can display freshness accurately.
router.get("/:id/location", requireActive, async (req, res, next) => {
  if (!pool || !req.authUser) return unavailable(res);
  try {
    const requestResult = await pool.query(
      "SELECT customer_id,assigned_driver_id FROM service_requests WHERE id=$1",
      [req.params.id]
    );
    if (!requestResult.rowCount) return res.status(404).json({ error: "Request not found" });
    const trip = requestResult.rows[0];
    const operations = ["admin", "support"].includes(req.authUser.role);
    if (!operations && trip.customer_id !== req.authUser.id && trip.assigned_driver_id !== req.authUser.id) {
      return res.status(403).json({ error: "You cannot access this trip location" });
    }
    const result = await pool.query(
      `SELECT latitude,longitude,accuracy_m,heading_deg,speed_mps,recorded_at,
              (recorded_at > now() - interval '60 seconds') AS is_fresh
       FROM trip_live_locations WHERE request_id=$1`,
      [req.params.id]
    );
    return res.json({ location: result.rows[0] ?? null });
  } catch (error) {
    return next(error);
  }
});

router.get("/:id", requireActive, async (req, res, next) => {
  if (!pool || !req.authUser) return unavailable(res);
  try {
    const result = await pool.query(
      `SELECT id,customer_id,assigned_driver_id,service_type,status,pickup_label,destination_label,
              pickup_lat,pickup_lng,destination_lat,destination_lng,vehicle_category,notes,
              scheduled_at,estimated_fare_kobo,currency,created_at,updated_at
       FROM service_requests WHERE id=$1`,
      [req.params.id]
    );
    if (!result.rowCount) return res.status(404).json({ error: "Request not found" });
    const item = result.rows[0];
    const allowed = req.authUser.role === "admin" || req.authUser.role === "support" ||
      item.customer_id === req.authUser.id || item.assigned_driver_id === req.authUser.id;
    if (!allowed) return res.status(403).json({ error: "You cannot access this request" });
    const events = await pool.query(
      "SELECT from_status,to_status,note,created_at FROM service_request_events WHERE request_id=$1 ORDER BY created_at ASC",
      [req.params.id]
    );
    return res.json({ request: item, events: events.rows });
  } catch (error) {
    return next(error);
  }
});

router.get("/", requireRoles("customer", "admin", "support"), async (req, res, next) => {
  if (!pool || !req.authUser) return unavailable(res);
  try {
    const operations = ["admin", "support"].includes(req.authUser.role);
    const result = operations
      ? await pool.query("SELECT id,service_type,status,pickup_label,destination_label,estimated_fare_kobo,currency,scheduled_at,created_at FROM service_requests ORDER BY created_at DESC LIMIT 100")
      : await pool.query("SELECT id,service_type,status,pickup_label,destination_label,estimated_fare_kobo,currency,scheduled_at,created_at FROM service_requests WHERE customer_id=$1 ORDER BY created_at DESC LIMIT 100", [req.authUser.id]);
    return res.json({ requests: result.rows });
  } catch (error) {
    return next(error);
  }
});

export default router;
