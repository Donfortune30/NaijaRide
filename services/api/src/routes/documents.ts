import { Router } from "express";
import { randomUUID } from "node:crypto";
import { authenticate } from "../auth";
import { pool } from "../db";

const router = Router();
const BUCKET = "naijaride-private-documents";
const MAX_BYTES = 8 * 1024 * 1024;
const MIME_EXT: Record<string,string> = {
  "image/jpeg":"jpg",
  "image/png":"png",
  "application/pdf":"pdf"
};
const TYPES = ["driver_license","insurance","vehicle_registration"] as const;

function storageConfig() {
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) return null;
  return { base: base.replace(/\/$/, ""), key };
}
function headers(key:string, extra:Record<string,string>={}) {
  return { Authorization: `Bearer ${key}`, apikey: key, ...extra };
}

router.use(authenticate);

// Binary uploads are streamed through the API; the privileged Storage key never
// reaches the browser. The request body is limited and MIME-checked server-side.
router.put("/:vehicleId/:documentType", async (req,res,next) => {
  if (!req.authUser || !["driver","haulier"].includes(req.authUser.role))
    return res.status(403).json({error:"Only driver and haulier accounts can upload vehicle documents"});
  const documentType = req.params.documentType;
  if (!TYPES.includes(documentType as typeof TYPES[number]))
    return res.status(400).json({error:"Unsupported document type"});
  const contentType = String(req.header("content-type") || "").split(";")[0].trim().toLowerCase();
  const extension = MIME_EXT[contentType];
  if (!extension) return res.status(415).json({error:"Upload a PDF, JPEG, or PNG document"});
  const body = req.body as Buffer;
  if (!Buffer.isBuffer(body) || body.length === 0 || body.length > MAX_BYTES)
    return res.status(413).json({error:"Document must be between 1 byte and 8 MB"});
  if (!pool) return res.status(503).json({error:"Document service is unavailable"});
  const config = storageConfig();
  if (!config) return res.status(503).json({error:"Private document storage is not configured"});
  try {
    const vehicle = await pool.query(
      "SELECT id,owner_id FROM vehicles WHERE id=$1",
      [req.params.vehicleId]
    );
    if (!vehicle.rowCount || vehicle.rows[0].owner_id !== req.authUser.id)
      return res.status(404).json({error:"Vehicle not found"});
    const objectPath = `${req.authUser.id}/${req.params.vehicleId}/${documentType}/${randomUUID()}.${extension}`;
    const uploaded = await fetch(`${config.base}/storage/v1/object/${BUCKET}/${objectPath}`, {
      method:"POST",
      headers:headers(config.key,{"Content-Type":contentType,"x-upsert":"false"}),
      body: new Uint8Array(body)
    });
    if (!uploaded.ok) {
      const detail = await uploaded.text();
      console.error("Private document upload failed", uploaded.status, detail.slice(0,500));
      return res.status(502).json({error:"Could not securely store the document"});
    }
    try {
      const saved = await pool.query(
        `INSERT INTO vehicle_documents(vehicle_id,owner_id,document_type,object_path,mime_type,file_size_bytes)
         VALUES($1,$2,$3,$4,$5,$6)
         ON CONFLICT(vehicle_id,document_type) DO UPDATE SET
           object_path=EXCLUDED.object_path,mime_type=EXCLUDED.mime_type,
           file_size_bytes=EXCLUDED.file_size_bytes,uploaded_at=now()
         RETURNING id,document_type,mime_type,file_size_bytes,uploaded_at`,
        [req.params.vehicleId,req.authUser.id,documentType,objectPath,contentType,body.length]
      );
      return res.status(201).json({document:saved.rows[0]});
    } catch (error) {
      await fetch(`${config.base}/storage/v1/object/${BUCKET}/${objectPath}`, {
        method:"DELETE",headers:headers(config.key)
      }).catch(()=>undefined);
      throw error;
    }
  } catch(error) { return next(error); }
});

router.get("/:vehicleId", async (req,res,next) => {
  if (!req.authUser || !pool) return res.status(503).json({error:"Document service is unavailable"});
  const config=storageConfig();
  if (!config) return res.status(503).json({error:"Private document storage is not configured"});
  try {
    const vehicle=await pool.query("SELECT owner_id FROM vehicles WHERE id=$1",[req.params.vehicleId]);
    if (!vehicle.rowCount) return res.status(404).json({error:"Vehicle not found"});
    const isOperations=["admin","support"].includes(req.authUser.role);
    if (!isOperations && vehicle.rows[0].owner_id!==req.authUser.id)
      return res.status(404).json({error:"Vehicle not found"});
    const docs=await pool.query(
      `SELECT id,document_type,object_path,mime_type,file_size_bytes,uploaded_at
       FROM vehicle_documents WHERE vehicle_id=$1 ORDER BY uploaded_at DESC`,
      [req.params.vehicleId]
    );
    const documents=[];
    for (const doc of docs.rows) {
      const signed=await fetch(`${config.base}/storage/v1/object/sign/${BUCKET}/${doc.object_path}`,{
        method:"POST",headers:headers(config.key,{"Content-Type":"application/json"}),
        body:JSON.stringify({expiresIn:300})
      });
      if (!signed.ok) {
        console.error("Private document signing failed",signed.status);
        return res.status(502).json({error:"Could not create a secure document link"});
      }
      const result=await signed.json() as {signedURL?:string};
      documents.push({...doc,downloadUrl:result.signedURL?.startsWith("http")
        ? result.signedURL : `${config.base}/storage/v1${result.signedURL ?? ""}`});
    }
    return res.json({documents,linkExpiresInSeconds:300});
  } catch(error) { return next(error); }
});

export default router;
