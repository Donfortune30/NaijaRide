import { Router } from "express";
import { z } from "zod";
import { pool } from "../db";
import { authenticate, requireActive, requireRoles } from "../auth";

const router=Router();
router.use(authenticate);
const createSchema=z.object({
 requestId:z.string().uuid(),
 category:z.enum(["emergency","safety_concern","accident","harassment","vehicle_issue","other"]),
 description:z.string().trim().min(5).max(1500),
 latitude:z.number().finite().min(-90).max(90).optional(),
 longitude:z.number().finite().min(-180).max(180).optional()
}).refine(v=>(v.latitude===undefined)===(v.longitude===undefined),{message:"Latitude and longitude must be supplied together"});
const updateSchema=z.object({
 status:z.enum(["investigating","resolved","false_alarm"]),
 resolutionNote:z.string().trim().max(1000).optional()
});
router.post("/",requireActive,async(req,res,next)=>{
 const parsed=createSchema.safeParse(req.body);
 if(!parsed.success)return res.status(400).json({error:"Invalid safety report",details:parsed.error.flatten()});
 if(!pool||!req.authUser)return res.status(503).json({error:"Safety reporting is unavailable"});
 try{
  const trip=await pool.query("SELECT id,customer_id,assigned_driver_id,status FROM service_requests WHERE id=$1",[parsed.data.requestId]);
  if(!trip.rowCount)return res.status(404).json({error:"Trip not found"});
  const item=trip.rows[0];
  const operations=["admin","support"].includes(req.authUser.role);
  if(!operations&&item.customer_id!==req.authUser.id&&item.assigned_driver_id!==req.authUser.id)return res.status(403).json({error:"You can only report an incident on your own trip"});
  if(["completed","cancelled"].includes(item.status))return res.status(409).json({error:"Safety reports are only available for active or recently assigned trips"});
  const created=await pool.query(
   "INSERT INTO safety_incidents(request_id,reporter_id,category,description,latitude,longitude) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,request_id,category,description,status,latitude,longitude,created_at",
   [item.id,req.authUser.id,parsed.data.category,parsed.data.description,parsed.data.latitude??null,parsed.data.longitude??null]
  );
  return res.status(201).json({incident:created.rows[0]});
 }catch(error){return next(error);}
});
router.get("/mine",requireActive,async(req,res,next)=>{
 if(!pool||!req.authUser)return res.status(503).json({error:"Safety reporting is unavailable"});
 try{
  const result=await pool.query(
   "SELECT id,request_id,category,description,status,resolution_note,created_at,updated_at,resolved_at FROM safety_incidents WHERE reporter_id=$1 ORDER BY created_at DESC LIMIT 50",
   [req.authUser.id]
  );
  return res.json({incidents:result.rows});
 }catch(error){return next(error);}
});
router.get("/",requireRoles("admin","support"),async(_req,res,next)=>{
 if(!pool)return res.status(503).json({error:"Safety operations database unavailable"});
 try{
  const result=await pool.query(
   `SELECT i.id,i.request_id,i.reporter_id,i.category,i.description,i.latitude,i.longitude,i.status,
           i.resolution_note,i.created_at,i.updated_at,i.resolved_at,
           u.full_name AS reporter_name,u.phone_e164 AS reporter_phone,
           r.service_type,r.status AS trip_status,r.pickup_label,r.destination_label
    FROM safety_incidents i
    JOIN users u ON u.id=i.reporter_id
    JOIN service_requests r ON r.id=i.request_id
    ORDER BY CASE WHEN i.status='open' THEN 0 WHEN i.status='investigating' THEN 1 ELSE 2 END,
             i.created_at DESC LIMIT 100`
  );
  return res.json({incidents:result.rows});
 }catch(error){return next(error);}
});
router.patch("/:id",requireRoles("admin","support"),async(req,res,next)=>{
 const parsed=updateSchema.safeParse(req.body);
 if(!parsed.success)return res.status(400).json({error:"Invalid incident update",details:parsed.error.flatten()});
 if(!pool||!req.authUser)return res.status(503).json({error:"Safety operations database unavailable"});
 try{
  const result=await pool.query(
   `UPDATE safety_incidents SET status=$1,resolution_note=$2,
       assigned_to=CASE WHEN $1='investigating' THEN $3 ELSE assigned_to END,
       resolved_at=CASE WHEN $1 IN ('resolved','false_alarm') THEN now() ELSE NULL END,
       updated_at=now()
     WHERE id=$4 AND status IN ('open','investigating')
     RETURNING id,status,resolution_note,assigned_to,updated_at,resolved_at`,
   [parsed.data.status,parsed.data.resolutionNote??null,req.authUser.id,req.params.id]
  );
  if(!result.rowCount)return res.status(404).json({error:"Open incident not found"});
  return res.json({incident:result.rows[0]});
 }catch(error){return next(error);}
});
export default router;
