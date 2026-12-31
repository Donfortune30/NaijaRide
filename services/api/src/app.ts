import express from "express"; import cors from "cors"; import helmet from "helmet"; import { z } from "zod";
const app=express(); app.use(helmet()); app.use(cors({origin:process.env.CORS_ORIGIN?.split(",")??true})); app.use(express.json({limit:"1mb"}));
app.get("/health",(_req,res)=>res.json({status:"ok",service:"naijaride-api",version:"0.1.0"}));
const requestSchema=z.object({pickup:z.string().min(3).max(240),destination:z.string().min(3).max(240),service:z.enum(["ride","haul"]).default("ride"),vehicleCategory:z.string().max(80).optional(),notes:z.string().max(1000).optional()});
app.post("/v1/requests/estimate",(req,res)=>{const parsed=requestSchema.safeParse(req.body);if(!parsed.success)return res.status(400).json({error:"Invalid request",details:parsed.error.flatten()});return res.status(501).json({error:"Fare estimation is not configured yet",request:parsed.data});});
app.use((_req,res)=>res.status(404).json({error:"Not found"})); export {app};
