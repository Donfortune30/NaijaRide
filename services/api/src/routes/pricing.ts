import { Router } from "express";
import { z } from "zod";
import { pool } from "../db";
import { authenticate, requireRoles } from "../auth";
import { calculateFare } from "../pricing";

const router=Router();
router.use(authenticate);

router.post("/quote",requireRoles("customer"),async(req,res,next)=>{
  const parsed=z.object({
    service:z.enum(["ride","haul"]),
    pickupLat:z.number().finite().min(-90).max(90),
    pickupLng:z.number().finite().min(-180).max(180),
    destinationLat:z.number().finite().min(-90).max(90),
    destinationLng:z.number().finite().min(-180).max(180),
    vehicleCategory:z.enum(["standard","van","pickup","truck","flatbed"]).optional()
  }).safeParse(req.body);
  if(!parsed.success)return res.status(400).json({error:"Invalid fare quote request"});
  if(!pool)return res.status(503).json({error:"Pricing service is unavailable"});
  try{
    const v=parsed.data;
    const category=v.service==="ride"?"standard":v.vehicleCategory;
    if(!category)return res.status(400).json({error:"Choose a haulage vehicle category"});
    const quote=await calculateFare(pool,v.service,category,v.pickupLat,v.pickupLng,v.destinationLat,v.destinationLng);
    if(!quote)return res.status(409).json({error:"Pricing has not yet been configured for this service"});
    return res.json({quote:{...quote,fareNaira:quote.fareKobo/100,
      baseFareNaira:quote.baseFareKobo/100,distanceFareNaira:quote.distanceFareKobo/100}});
  }catch(error){return next(error);}
});

router.get("/admin",requireRoles("admin","support"),async(_req,res,next)=>{
  if(!pool)return res.status(503).json({error:"Pricing service is unavailable"});
  try{
    const result=await pool.query(
      `SELECT service_type,vehicle_category,base_fare_kobo,per_km_kobo,minimum_fare_kobo,is_active,updated_at
       FROM service_pricing ORDER BY service_type,vehicle_category`
    );
    return res.json({pricing:result.rows});
  }catch(error){return next(error);}
});

router.put("/admin/:serviceType/:vehicleCategory",requireRoles("admin"),async(req,res,next)=>{
  const params=z.object({serviceType:z.enum(["ride","haul"]),vehicleCategory:z.enum(["standard","van","pickup","truck","flatbed"])}).safeParse(req.params);
  const body=z.object({
    baseFareNaira:z.number().finite().min(0).max(10000000),
    perKmNaira:z.number().finite().min(0).max(10000000),
    minimumFareNaira:z.number().finite().min(0).max(10000000),
    isActive:z.boolean().default(true)
  }).safeParse(req.body);
  if(!params.success||!body.success)return res.status(400).json({error:"Invalid pricing values"});
  if(params.data.serviceType==="ride"&&params.data.vehicleCategory!=="standard")
    return res.status(400).json({error:"Ride pricing must use the standard category"});
  if(params.data.serviceType==="haul"&&params.data.vehicleCategory==="standard")
    return res.status(400).json({error:"Choose a haulage vehicle category"});
  if(!pool||!req.authUser)return res.status(503).json({error:"Pricing service is unavailable"});
  const value=body.data;
  try{
    const result=await pool.query(
      `INSERT INTO service_pricing(service_type,vehicle_category,base_fare_kobo,per_km_kobo,minimum_fare_kobo,is_active,updated_by,updated_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,now())
       ON CONFLICT(service_type,vehicle_category) DO UPDATE SET
         base_fare_kobo=EXCLUDED.base_fare_kobo,per_km_kobo=EXCLUDED.per_km_kobo,
         minimum_fare_kobo=EXCLUDED.minimum_fare_kobo,is_active=EXCLUDED.is_active,
         updated_by=EXCLUDED.updated_by,updated_at=now()
       RETURNING service_type,vehicle_category,base_fare_kobo,per_km_kobo,minimum_fare_kobo,is_active,updated_at`,
      [params.data.serviceType,params.data.vehicleCategory,Math.round(value.baseFareNaira*100),
       Math.round(value.perKmNaira*100),Math.round(value.minimumFareNaira*100),value.isActive,req.authUser.id]
    );
    return res.json({pricing:result.rows[0]});
  }catch(error){return next(error);}
});

export default router;
