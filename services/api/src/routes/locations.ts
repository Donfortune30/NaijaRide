import { Router } from "express";
import { z } from "zod";

const router = Router();
const CACHE_TTL_MS = 15 * 60 * 1000;
const MIN_REQUEST_INTERVAL_MS = 1100;
const cache = new Map<string, { expiresAt: number; results: GeoResult[] }>();
type GeoResult = { lat: number; lon: number; display_name: string };
let nextRequestAt = 0;
let requestQueue: Promise<void> = Promise.resolve();

async function waitForNominatimSlot() {
  const task = requestQueue.then(async () => {
    const delay = Math.max(0, nextRequestAt - Date.now());
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    nextRequestAt = Date.now() + MIN_REQUEST_INTERVAL_MS;
  });
  requestQueue = task.catch(() => undefined);
  await task;
}

async function searchNominatim(query: string): Promise<GeoResult[]> {
  await waitForNominatimSlot();
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "5");
  url.searchParams.set("countrycodes", "ng");
  url.searchParams.set("q", query);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "NaijaRide/0.5 (+https://github.com/Donfortune30/NaijaRide)"
      },
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) {
    console.warn("Location provider returned HTTP", response.status);
    throw new Error("Location provider unavailable");
  }

  const raw = await response.json() as Array<{ lat?: string; lon?: string; display_name?: string }>;
  return raw.map(item => ({
    lat: Number(item.lat),
    lon: Number(item.lon),
    display_name: String(item.display_name ?? "")
  })).filter(item => Number.isFinite(item.lat) && Number.isFinite(item.lon) &&
    item.lat >= -90 && item.lat <= 90 && item.lon >= -180 && item.lon <= 180);
}

router.get("/search", async (req, res) => {
  const parsed = z.string().trim().min(3).max(160).safeParse(req.query.q);
  if (!parsed.success) return res.status(400).json({ error: "Enter a location with at least 3 characters." });

  const query = parsed.data.replace(/\\s+/g, " ").replace(/[, ]+$/, "");
  const key = query.toLocaleLowerCase("en-NG");
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return res.json({ results: cached.results });

  try {
    // Try the exact user phrase first, then a Nigeria-qualified variant. This
    // helps resolve neighbourhoods and landmarks whose names are ambiguous.
    let results = await searchNominatim(query);
    if (!results.length && !/\\bnigeria\\b/i.test(query)) {
      results = await searchNominatim(query + ", Nigeria");
    }

    cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, results });
    if (cache.size > 500) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey) cache.delete(oldestKey);
    }
    return res.json({ results });
  } catch (error) {
    console.error("Location lookup failed", error instanceof Error ? error.name : "unknown error");
    return res.status(503).json({ error: "Location search is temporarily unavailable. Please retry in a moment." });
  }
});

export default router;
