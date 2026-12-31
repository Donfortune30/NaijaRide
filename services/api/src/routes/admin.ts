import { Router } from "express";
import { createHmac, randomInt } from "node:crypto";
import { z } from "zod";
import { pool } from "../db";
import { requireRoles } from "../auth";
import { sendOtpSms } from "../providers/sms";
const router=Router();
const phoneSchema=z.string().regex(/^\+234[789][01]\d{8}$/);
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
