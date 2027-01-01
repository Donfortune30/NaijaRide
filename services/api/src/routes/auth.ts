import { Router } from "express";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { pool } from "../db";
import { issueAccessToken, authenticate } from "../auth";
import { sendOtpSms } from "../providers/sms";

const router = Router();
const phoneSchema = z.string().regex(/^\+234[789]\d{9}$/, "Use a valid Nigerian mobile number in +234 format");
const requestSchema = z.object({
  phone: phoneSchema,
  fullName: z.string().trim().min(2).max(160),
  role: z.enum(["customer", "driver", "haulier"]).default("customer")
});
const verifySchema = z.object({ phone: phoneSchema, code: z.string().regex(/^\d{6}$/) });
const otpHash = (phone: string, code: string) => createHmac("sha256", process.env.OTP_HASH_SECRET ?? process.env.JWT_SECRET ?? "not-configured").update(`${phone}:${code}`).digest("hex");
const sameHash = (a: string, b: string) => {
  const left = Buffer.from(a, "hex"), right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
};

router.post("/otp/request", async (req, res, next) => {
  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid registration details", details: parsed.error.flatten() });
  if (!pool) return res.status(503).json({ error: "Account service is not connected to its database" });
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || !process.env.OTP_HASH_SECRET || process.env.OTP_HASH_SECRET.length < 32) {
    return res.status(503).json({ error: "Authentication security is not configured" });
  }
  const { phone, fullName, role } = parsed.data;
  try {
    const limits = await pool.query(
      "SELECT count(*)::int AS count, max(created_at) AS latest FROM otp_challenges WHERE phone_e164=$1 AND created_at > now() - interval '15 minutes'",
      [phone]
    );
    if (limits.rows[0].count >= 3) return res.status(429).json({ error: "Too many codes requested. Try again later." });
    const latest = limits.rows[0].latest as Date | null;
    if (latest && Date.now() - new Date(latest).getTime() < 60_000) return res.status(429).json({ error: "Please wait before requesting another code." });
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const inserted = await pool.query(
      "INSERT INTO otp_challenges(phone_e164,code_hash,full_name,requested_role,expires_at,delivery_status) VALUES($1,$2,$3,$4,now()+interval '5 minutes','pending') RETURNING id",
      [phone, otpHash(phone, code), fullName, role]
    );
    try {
      await sendOtpSms(phone, code);
      await pool.query("UPDATE otp_challenges SET delivery_status='sent' WHERE id=$1", [inserted.rows[0].id]);
    } catch (error) {
      await pool.query("UPDATE otp_challenges SET delivery_status='failed' WHERE id=$1", [inserted.rows[0].id]);
      return res.status(503).json({ error: "We could not send your verification code. Please try again later." });
    }
    return res.status(202).json({ message: "Verification code sent", expiresInSeconds: 300 });
  } catch (error) { return next(error); }
});

router.post("/otp/verify", async (req, res, next) => {
  const parsed = verifySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid verification details", details: parsed.error.flatten() });
  if (!pool) return res.status(503).json({ error: "Account service is not connected to its database" });
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || !process.env.OTP_HASH_SECRET || process.env.OTP_HASH_SECRET.length < 32) {
    return res.status(503).json({ error: "Authentication security is not configured" });
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const challenge = await client.query(
      "SELECT id,code_hash,full_name,requested_role,expires_at,attempts,delivery_status FROM otp_challenges WHERE phone_e164=$1 AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1 FOR UPDATE",
      [parsed.data.phone]
    );
    if (!challenge.rowCount) { await client.query("ROLLBACK"); return res.status(400).json({ error: "No active verification code. Request a new code." }); }
    const c = challenge.rows[0];
    if (c.delivery_status !== "sent" || new Date(c.expires_at).getTime() < Date.now() || c.attempts >= 5) {
      await client.query("ROLLBACK"); return res.status(400).json({ error: "Verification code expired or locked. Request a new code." });
    }
    if (!sameHash(String(c.code_hash), otpHash(parsed.data.phone, parsed.data.code))) {
      await client.query("UPDATE otp_challenges SET attempts=attempts+1 WHERE id=$1", [c.id]);
      await client.query("COMMIT");
      return res.status(400).json({ error: "Incorrect verification code" });
    }
    await client.query("UPDATE otp_challenges SET consumed_at=now() WHERE id=$1", [c.id]);
    let userResult = await client.query("SELECT id,full_name,phone_e164,role,account_status FROM users WHERE phone_e164=$1 FOR UPDATE", [parsed.data.phone]);
    if (!userResult.rowCount) {
      const created = await client.query(
        "INSERT INTO users(full_name,phone_e164,role,account_status) VALUES($1,$2,$3,$4) RETURNING id,full_name,phone_e164,role,account_status",
        [c.full_name, parsed.data.phone, c.requested_role, c.requested_role === "customer" ? "active" : "pending"]
      );
      userResult = created;
    }
    const user = userResult.rows[0];
    await client.query("COMMIT");
    const accessToken = issueAccessToken({ id: user.id, role: user.role, accountStatus: user.account_status });
    return res.json({
      accessToken, tokenType: "Bearer", expiresInSeconds: 3600,
      user: { id: user.id, fullName: user.full_name, phone: user.phone_e164, role: user.role, accountStatus: user.account_status }
    });
  } catch (error) { await client.query("ROLLBACK"); return next(error); }
  finally { client.release(); }
});

// Development-only session creation. This route is enabled only by an explicit
// deployment flag and must be disabled before public production launch.
router.post("/dev/session", async (req, res, next) => {
  if (process.env.NAIJARIDE_DEV_AUTH_BYPASS !== "true") return res.status(404).json({ error: "Not found" });
  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid development account details", details: parsed.error.flatten() });
  if (!pool) return res.status(503).json({ error: "Account service is not connected to its database" });
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) return res.status(503).json({ error: "Authentication security is not configured" });
  try {
    const { phone, fullName, role } = parsed.data;
    const result = await pool.query(
      "INSERT INTO users(full_name,phone_e164,role,account_status) VALUES($1,$2,$3,$4) ON CONFLICT(phone_e164) DO UPDATE SET full_name=EXCLUDED.full_name RETURNING id,full_name,phone_e164,role,account_status",
      [fullName, phone, role, role === "customer" ? "active" : "pending"]
    );
    const user = result.rows[0];
    const accessToken = issueAccessToken({ id: user.id, role: user.role, accountStatus: user.account_status });
    return res.json({ accessToken, tokenType: "Bearer", expiresInSeconds: 3600,
      user: { id: user.id, fullName: user.full_name, phone: user.phone_e164, role: user.role, accountStatus: user.account_status }, developmentOnly: true });
  } catch (error) { return next(error); }
});


const devAdminSchema = z.object({ phone: phoneSchema, fullName: z.string().trim().min(2).max(160) });
router.post("/dev/admin-session", async (req, res, next) => {
  if (process.env.NAIJARIDE_DEV_AUTH_BYPASS !== "true") return res.status(404).json({ error: "Not found" });
  const parsed = devAdminSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a valid name and Nigerian mobile number" });
  const allowedPhone = process.env.NAIJARIDE_DEV_ADMIN_PHONE;
  if (!allowedPhone || parsed.data.phone !== allowedPhone) return res.status(403).json({ error: "This phone number is not authorised for development administrator access." });
  if (!pool) return res.status(503).json({ error: "Account service is not connected to its database" });
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) return res.status(503).json({ error: "Authentication security is not configured" });
  try {
    const result = await pool.query(
      "INSERT INTO users(full_name,phone_e164,role,account_status) VALUES($1,$2,'admin','active') ON CONFLICT(phone_e164) DO UPDATE SET full_name=EXCLUDED.full_name,role='admin',account_status='active',updated_at=now() RETURNING id,full_name,phone_e164,role,account_status",
      [parsed.data.fullName, parsed.data.phone]
    );
    const user = result.rows[0];
    const accessToken = issueAccessToken({ id: user.id, role: user.role, accountStatus: user.account_status });
    return res.json({ accessToken, tokenType: "Bearer", expiresInSeconds: 3600,
      user: { id: user.id, fullName: user.full_name, phone: user.phone_e164, role: user.role, accountStatus: user.account_status }, developmentOnly: true });
  } catch (error) { return next(error); }
});

router.get("/me", authenticate, async (req, res, next) => {
  if (!pool || !req.authUser) return res.status(503).json({ error: "Account service unavailable" });
  try {
    const result = await pool.query("SELECT id,full_name,phone_e164,email,role,account_status,created_at FROM users WHERE id=$1", [req.authUser.id]);
    if (!result.rowCount) return res.status(401).json({ error: "Account not found" });
    const u = result.rows[0];
    return res.json({ user: { id:u.id,fullName:u.full_name,phone:u.phone_e164,email:u.email,role:u.role,accountStatus:u.account_status,createdAt:u.created_at } });
  } catch (error) { return next(error); }
});
export default router;
