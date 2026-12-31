import type { Request, Response, NextFunction } from "express";
import jwt, { type JwtPayload } from "jsonwebtoken";

export type AppRole = "customer" | "driver" | "haulier" | "admin" | "support";
export interface AuthUser { id: string; role: AppRole; accountStatus: "pending" | "active" | "suspended" | "closed" }
declare global { namespace Express { interface Request { authUser?: AuthUser } } }

const secret = () => process.env.JWT_SECRET;
export function issueAccessToken(user: AuthUser) {
  const key = secret();
  if (!key || key.length < 32) throw new Error("JWT_SECRET must contain at least 32 characters");
  return jwt.sign({ role: user.role, accountStatus: user.accountStatus }, key, {
    subject: user.id, issuer: "naijaride-api", audience: "naijaride-app", expiresIn: "1h"
  });
}
export function authenticate(req: Request, res: Response, next: NextFunction) {
  const key = secret();
  if (!key || key.length < 32) return res.status(503).json({ error: "Authentication is not configured" });
  const value = req.header("authorization");
  if (!value?.startsWith("Bearer ")) return res.status(401).json({ error: "Authentication required" });
  try {
    const payload = jwt.verify(value.slice(7), key, { issuer: "naijaride-api", audience: "naijaride-app" }) as JwtPayload;
    if (typeof payload.sub !== "string" || !["customer","driver","haulier","admin","support"].includes(String(payload.role))) {
      return res.status(401).json({ error: "Invalid access token" });
    }
    req.authUser = { id: payload.sub, role: payload.role as AppRole, accountStatus: payload.accountStatus as AuthUser["accountStatus"] };
    return next();
  } catch { return res.status(401).json({ error: "Invalid or expired access token" }); }
}
export function requireActive(req: Request, res: Response, next: NextFunction) {
  if (!req.authUser) return res.status(401).json({ error: "Authentication required" });
  if (req.authUser.accountStatus !== "active") return res.status(403).json({ error: "Account is pending verification or is not active" });
  return next();
}
export function requireRoles(...roles: AppRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.authUser) return res.status(401).json({ error: "Authentication required" });
    if (!roles.includes(req.authUser.role)) return res.status(403).json({ error: "Insufficient permissions" });
    if (req.authUser.accountStatus !== "active") return res.status(403).json({ error: "Account is not active" });
    return next();
  };
}
