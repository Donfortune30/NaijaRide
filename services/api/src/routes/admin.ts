import { Router } from "express";
import { createHmac, randomInt } from "node:crypto";
import { z } from "zod";
import { pool } from "../db";
import { authenticate, requireRoles } from "../auth";
import { sendOtpSms } from "../providers/sms";
const router=Router();
const phoneSchema=z.string().regex(/^\+234[789]\d{9}$/);
const otpHash=(phone:string,code:string)=>createHmac("sha256",process.env.OTP_HASH_SECRET??"not-configured").update(`${phone}:${code}`).digest("hex");
router.post("/auth/otp/request",async(req,res,next)=>{
 const parsed=z.object({phone:phoneSchema}).safeParse(req.body);
 if(!parsed.success)return res.status(400).json({error:"Enter a valid Nigerian +234 mobile number"});
 if(!pool)return res.status(503).json({error:"Admin authentication is unavailable"});
 if(!process.env.JWT_SECRET||process.env.JWT_SECRET.length<32||!process.env.OTP_HASH_SECRET||process.env.OTP_HASH_SECRET.length<32)return res.status(503).json({error:"Authentication security is not configured"});
 try{
  const found=await pool.query("SELECT full_name FROM users WHERE phone_e164=$1 AND role IN ('admin','support') AND account_status='active'",[parsed.data.phone]);
  // Always return the same response for unknown and eligible accounts to reduce account enumeration.
  if(!found.rowCount)return res.status(202).json({message:"If this number belongs to an active operations account, a code will be sent."});
  const limits=await pool.query("SELECT count(*)::int AS count,max(created_at) AS latest FROM otp_challenges WHERE phone_e164=$1 AND created_at>now()-interval '15 minutes'",[parsed.data.phone]);
  if(limits.rows[0].count>=3)return res.status(429).json({error:"Too many codes requested. Try again later."});
  const latest=limits.rows[0].latest as Date|null;
  if(latest&&Date.now()-new Date(latest).getTime()<60_000)return res.status(429).json({error:"Please wait before requesting another code."});
  const code=String(randomInt(0,1_000_000)).padStart(6,"0");
  const inserted=await pool.query("INSERT INTO otp_challenges(phone_e164,code_hash,full_name,requested_role,expires_at,delivery_status) VALUES($1,$2,$3,'customer',now()+interval '5 minutes','pending') RETURNING id",[parsed.data.phone,otpHash(parsed.data.phone,code),found.rows[0].full_name]);
  try{await sendOtpSms(parsed.data.phone,code);await pool.query("UPDATE otp_challenges SET delivery_status='sent' WHERE id=$1",[inserted.rows[0].id]);}
  catch{await pool.query("UPDATE otp_challenges SET delivery_status='failed' WHERE id=$1",[inserted.rows[0].id]);return res.status(503).json({error:"Could not send the verification code"});}
  return res.status(202).json({message:"If this number belongs to an active operations account, a code will be sent.",expiresInSeconds:300});
 }catch(error){return next(error);}
});

// OTP request remains public; authenticate all operations endpoints below.
router.use(authenticate);
router.get("/vehicles",requireRoles("admin","support"),async(req,res,next)=>{
 if(!pool)return res.status(503).json({error:"Operations database unavailable"});
 const status=typeof req.query.status==="string"?req.query.status:"pending";
 if(!["pending","approved","rejected","all"].includes(status))return res.status(400).json({error:"Invalid vehicle review status"});
 try{
  const result=await pool.query(
   `SELECT v.id,v.owner_id,v.category,v.registration_number,v.capacity_kg,v.make,v.model,v.colour,v.manufacture_year,
           v.driver_license_number,v.insurance_policy_number,v.verification_status,v.review_note,v.submitted_at,
           u.full_name,u.phone_e164,u.role
    FROM vehicles v JOIN users u ON u.id=v.owner_id
    WHERE ($1='all' OR v.verification_status=$1)
    ORDER BY v.submitted_at ASC LIMIT 100`,[status]);
  return res.json({vehicles:result.rows});
 }catch(error){return next(error);}
});
router.patch("/vehicles/:id/review",requireRoles("admin"),async(req,res,next)=>{
 const parsed=z.object({decision:z.enum(["approved","rejected"]),note:z.string().trim().max(500).optional()}).safeParse(req.body);
 if(!parsed.success)return res.status(400).json({error:"Invalid review decision"});
 if(!pool||!req.authUser)return res.status(503).json({error:"Operations database unavailable"});
 const client=await pool.connect();
 try{
  await client.query("BEGIN");
  const found=await client.query("SELECT id,owner_id,verification_status FROM vehicles WHERE id=$1 FOR UPDATE",[req.params.id]);
  if(!found.rowCount){await client.query("ROLLBACK");return res.status(404).json({error:"Vehicle not found"});}
  if(found.rows[0].verification_status!=="pending"){await client.query("ROLLBACK");return res.status(409).json({error:"This vehicle has already been reviewed"});}
  const updated=await client.query(
   "UPDATE vehicles SET verification_status=$1,review_note=$2,reviewed_at=now(),reviewed_by=$3 WHERE id=$4 RETURNING id,verification_status,review_note,reviewed_at",
   [parsed.data.decision,parsed.data.note??null,req.authUser.id,req.params.id]);
  if(parsed.data.decision==="approved"){
   await client.query("UPDATE users SET account_status='active',updated_at=now() WHERE id=$1 AND role IN ('driver','haulier')",[found.rows[0].owner_id]);
  }
  await client.query("COMMIT");
  return res.json({vehicle:updated.rows[0],accountActivated:parsed.data.decision==="approved"});
 }catch(error){await client.query("ROLLBACK");return next(error);}
 finally{client.release();}
});
router.get("/users",requireRoles("admin","support"),async(req,res,next)=>{
 if(!pool)return res.status(503).json({error:"Operations database unavailable"});
 const parsed=z.object({q:z.string().trim().max(100).optional(),role:z.enum(["customer","driver","haulier","admin","support"]).optional(),status:z.string().trim().min(1).max(32).optional()}).safeParse(req.query);
 if(!parsed.success)return res.status(400).json({error:"Invalid directory filters"});
 try{
  const result=await pool.query(
   `SELECT id,full_name,phone_e164,role,account_status,created_at,updated_at
    FROM users
    WHERE ($1::text IS NULL OR role=$1)
      AND ($2::text IS NULL OR account_status=$2)
      AND ($3::text IS NULL OR full_name ILIKE '%'||$3||'%' OR phone_e164 ILIKE '%'||$3||'%')
    ORDER BY created_at DESC LIMIT 100`,
   [parsed.data.role??null,parsed.data.status??null,parsed.data.q||null]);
  return res.json({users:result.rows});
 }catch(error){return next(error);}
});
router.get("/overview",requireRoles("admin","support"),async(req,res,next)=>{
 if(!pool)return res.status(503).json({error:"Operations database unavailable"});
 try{
  const [users,roles,requests]=await Promise.all([
   pool.query("SELECT count(*)::int AS total FROM users"),
   pool.query("SELECT role,account_status,count(*)::int AS count FROM users GROUP BY role,account_status"),
   pool.query("SELECT service_type,status,count(*)::int AS count FROM service_requests GROUP BY service_type,status")
  ]);
  const byRole=Object.fromEntries(roles.rows.map(r=>[`${r.role}:${r.account_status}`,r.count]));
  const byRequest=Object.fromEntries(requests.rows.map(r=>[`${r.service_type}:${r.status}`,r.count]));
  return res.json({generatedAt:new Date().toISOString(),users:{total:users.rows[0].total,customers:byRole["customer:active"]??0,drivers:byRole["driver:active"]??0,pendingDrivers:byRole["driver:pending"]??0,hauliers:byRole["haulier:active"]??0,pendingHauliers:byRole["haulier:pending"]??0},requests:{rides:requests.rows.filter(r=>r.service_type==="ride").reduce((n,r)=>n+r.count,0),hauls:requests.rows.filter(r=>r.service_type==="haul").reduce((n,r)=>n+r.count,0),activeRides:byRequest["ride:accepted"]??0,activeHauls:byRequest["haul:accepted"]??0}});
 }catch(error){return next(error);}
});
export default router;
