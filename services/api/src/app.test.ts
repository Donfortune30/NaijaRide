import {describe,it,expect,vi,afterEach} from "vitest"; import request from "supertest"; import {app} from "./app"; import {issueAccessToken} from "./auth";
process.env.JWT_SECRET ??= "naijaride-test-secret-with-more-than-32-characters";
afterEach(() => { vi.unstubAllGlobals(); });
describe("API foundation",()=>{it("searches Nigerian locations through the API proxy", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify([
    { lat: "4.8156", lon: "7.0498", display_name: "Port Harcourt, Rivers, Nigeria" }
  ]), { status: 200, headers: { "Content-Type": "application/json" } })));
  const result = await request(app).get("/v1/locations/search?q=Port%20Harcourt");
  expect(result.status).toBe(200);
  expect(result.body.results[0]).toMatchObject({ lat: 4.8156, lon: 7.0498 });
  expect(fetch).toHaveBeenCalledTimes(1);
});
it("retries a missing location with Nigeria context", async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } }))
    .mockResolvedValueOnce(new Response(JSON.stringify([
      { lat: "4.8156", lon: "7.0498", display_name: "Rumuokoro, Port Harcourt, Rivers, Nigeria" }
    ]), { status: 200, headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", fetchMock);
  const result = await request(app).get("/v1/locations/search?q=Rumuokoro%20Junction");
  expect(result.status).toBe(200);
  expect(result.body.results[0].display_name).toContain("Rumuokoro");
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(String(fetchMock.mock.calls[1][0])).toContain("Rumuokoro+Junction%2C+Nigeria");
});
it("rejects short location searches", async () => {
  const result = await request(app).get("/v1/locations/search?q=ab");
  expect(result.status).toBe(400);
});
it("returns health",async()=>{const r=await request(app).get("/health");expect(r.status).toBe(200);expect(r.body.service).toBe("naijaride-api");});it("validates Nigerian phone format before database access",async()=>{const r=await request(app).post("/v1/auth/otp/request").send({phone:"08012345678",fullName:"Test User",role:"customer"});expect(r.status).toBe(400);});it("protects customer request creation",async()=>{const r=await request(app).post("/v1/requests").send({});expect(r.status).toBe(401);});it("protects live trip location reads",async()=>{const r=await request(app).get("/v1/requests/00000000-0000-0000-0000-000000000001/location");expect(r.status).toBe(401);});it("protects live trip location writes",async()=>{const r=await request(app).put("/v1/requests/00000000-0000-0000-0000-000000000001/location").send({latitude:6.45,longitude:3.39});expect(r.status).toBe(401);});it("rejects unsupported public admin registration",async()=>{const r=await request(app).post("/v1/auth/otp/request").send({phone:"+2348031234567",fullName:"Test User",role:"admin"});expect(r.status).toBe(400);});it("validates admin OTP phone number",async()=>{const r=await request(app).post("/v1/admin/auth/otp/request").send({phone:"08012345678"});expect(r.status).toBe(400);});it("protects operations metrics",async()=>{const r=await request(app).get("/v1/admin/overview");expect(r.status).toBe(401);});it("authenticates valid operations tokens before loading admin metrics",async()=>{const token=issueAccessToken({id:"00000000-0000-0000-0000-000000000001",role:"admin",accountStatus:"active"});const r=await request(app).get("/v1/admin/overview").set("Authorization","Bearer "+token);expect(r.status).not.toBe(401);expect(r.status).not.toBe(403);});it("authenticates valid customer tokens before loading requests",async()=>{const token=issueAccessToken({id:"00000000-0000-0000-0000-000000000002",role:"customer",accountStatus:"active"});const r=await request(app).get("/v1/requests").set("Authorization","Bearer "+token);expect(r.status).not.toBe(401);expect(r.status).not.toBe(403);});it("protects SOS incident reporting",async()=>{const r=await request(app).post("/v1/incidents").send({});expect(r.status).toBe(401);});it("protects the operations incident queue",async()=>{const r=await request(app).get("/v1/incidents");expect(r.status).toBe(401);});it("protects fare quote requests",async()=>{const r=await request(app).post("/v1/pricing/quote").send({});expect(r.status).toBe(401);});it("protects pricing administration",async()=>{const r=await request(app).get("/v1/pricing/admin");expect(r.status).toBe(401);});it("protects service zone management",async()=>{const r=await request(app).get("/v1/admin/zones");expect(r.status).toBe(401);});it("protects the operations audit log",async()=>{const r=await request(app).get("/v1/admin/audit-log");expect(r.status).toBe(401);});});