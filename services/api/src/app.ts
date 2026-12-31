import express from "express"; import cors from "cors"; import helmet from "helmet"; import requests from "./routes/requests"; import auth from "./routes/auth"; import admin from "./routes/admin";
const app=express(); app.use(helmet()); app.use(cors({origin:process.env.CORS_ORIGIN?.split(",")??true})); app.use(express.json({limit:"1mb"}));
app.get("/health",(_req,res)=>res.json({status:"ok",service:"naijaride-api",version:"0.4.0"}));
app.use("/v1/auth",auth);
app.use("/v1/admin",admin);
app.use("/v1/requests",requests);
app.use((err:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{console.error("Unhandled API error",err);return res.status(500).json({error:"Internal server error"});});
app.use((_req,res)=>res.status(404).json({error:"Not found"})); export {app};
