import { Router } from "express";
import { z } from "zod";
import { pool } from "../db";
import { authenticate } from "../auth";

const router = Router();
const schema = z.object({
  category: z.enum(["motorcycle","sedan","suv","minibus","van","pickup","truck","flatbed","tipper","tanker"]),
  registrationNumber: z.string().trim().min(4).max(32).transform(v=>v.toUpperCase()),
  make: z.string().trim().min(2).max(80),
  model: z.string().trim().min(1).max(80),
  colour: z.string().trim().min(2).max(40),
  manufactureYear: z.number().int().min(1980).max(new Date().getFullYear()+1),
  capacityKg: z.number().positive().max(100000).optional(),
  driverLicenseNumber: z.string().trim().min(4).max(80).optional(),
  insurancePolicyNumber: z.string().trim().min(4).max(100).optional()
});
router.use(authenticate);
router.post("/", async (req,res,next) => {
  if (!req.authUser || !["driver","haulier"].includes(req.authUser.role)) return res.status(403).json({error:"Only driver and haulier accounts can register vehicles"});
  if (["suspended","closed"].includes(req.authUser.accountStatus)) return res.status(403).json({error:"This account cannot submit vehicles"});
  const parsed=schema.safeParse(req.body);
  if(!parsed.success)return res.status(400).json({error:"Check the vehicle details and try again",details:parsed.error.flatten()});
  if(!pool)return res.status(503).json({error:"Vehicle service is unavailable"});
  try {
    const v=parsed.data;
    const result=await pool.query(
      `INSERT INTO vehicles(owner_id,category,registration_number,capacity_kg,make,model,colour,manufacture_year,driver_license_number,insurance_policy_number)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING id,category,registration_number,capacity_kg,make,model,colour,manufacture_year,verification_status,submitted_at`,
      [req.authUser.id,v.category,v.registrationNumber,v.capacityKg??null,v.make,v.model,v.colour,v.manufactureYear,v.driverLicenseNumber??null,v.insurancePolicyNumber??null]
    );
    return res.status(201).json({vehicle:result.rows[0]});
  } catch(error:any) {
    if(error?.code==="23505")return res.status(409).json({error:"That vehicle registration number is already registered"});
    return next(error);
  }
});
router.get("/me",async(req,res,next)=>{
  if(!req.authUser)return res.status(401).json({error:"Authentication required"});
  if(!pool)return res.status(503).json({error:"Vehicle service is unavailable"});
  try {
    const result=await pool.query(
      `SELECT id,category,registration_number,capacity_kg,make,model,colour,manufacture_year,verification_status,review_note,submitted_at,reviewed_at
       FROM vehicles WHERE owner_id=$1 ORDER BY submitted_at DESC`,[req.authUser.id]);
    return res.json({vehicles:result.rows});
  }catch(error){return next(error);}
});
export default router;
