// Cloudflare Worker behind the globe: worldwide aircraft for browsers.
// One Durable Object gathers positions while somebody is watching, then sleeps.
import { DurableObject } from "cloudflare:workers";
import TILES from "./tiles.json";

const SITES = [
  "https://willyclayton.github.io",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
];
const MINUTE = 60000,
  IDLE = 90000,
  PLANE_AGE = 5 * MINUTE,
  RAD = Math.PI / 180;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const number = (v, limit) => {
  const n = Number(v);
  return v !== null && v !== "" && Math.abs(n) <= limit ? n : null;
};

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin"),
      url = new URL(request.url);
    const headers = {
      "Access-Control-Allow-Origin": SITES.includes(origin) ? origin : SITES[0],
      Vary: "Origin",
      "Cache-Control": "no-store",
    };
    if (request.method !== "GET" || url.pathname !== "/planes")
      return new Response("Not found", { status: 404, headers });
    const hub = env.HUB.get(env.HUB.idFromName("globe")),
      q = url.searchParams,
      since = number(q.get("since"), 1e14) ?? 0;
    const body = await hub.planes(
      number(q.get("lat"), 90),
      number(q.get("lon"), 180),
      since,
    );
    return Response.json(body, { headers });
  },
};

export class Hub extends DurableObject {
  aircraft = new Map();
  views = new Map();
  tiles = TILES.map(([lat, lon, w]) => ({ lat, lon, count: w, at: 0 }));
  planesWanted = 0;

  planes(lat, lon, since) {
    const now = Date.now();
    this.planesWanted = now;
    if (lat !== null && lon !== null)
      this.views.set(Math.round(lat / 4) + "," + Math.round(lon / 4), {
        lat,
        lon,
        at: now,
      });
    if (!this.sweeping)
      this.sweeping = this.sweep().finally(() => (this.sweeping = null));
    const items = [];
    for (const [id, a] of this.aircraft)
      if (now - a.item[10] > PLANE_AGE) this.aircraft.delete(id);
      else if (a.at > since) items.push(a.item);
    return {
      now,
      items,
      error: this.aircraft.size ? undefined : this.planeError,
    };
  }
  // Every other request goes to what people are looking at, the rest worldwide.
  next(turn) {
    const now = Date.now();
    for (const [k, v] of this.views)
      if (now - v.at > 30000) this.views.delete(k);
    let best, score;
    if (turn % 2 && this.views.size) {
      score = 8000;
      for (const t of this.tiles)
        for (const v of this.views.values()) {
          const c =
            Math.sin(t.lat * RAD) * Math.sin(v.lat * RAD) +
            Math.cos(t.lat * RAD) *
              Math.cos(v.lat * RAD) *
              Math.cos((t.lon - v.lon) * RAD);
          if (c > Math.cos(8 * RAD) && now - t.at > score)
            [score, best] = [now - t.at, t];
        }
    }
    if (best) return best;
    score = 0;
    for (const t of this.tiles) {
      const s = Math.min(now - t.at, 30 * MINUTE) * Math.sqrt(t.count + 0.05);
      if (s > score) [score, best] = [s, t];
    }
    return best;
  }
  async sweep() {
    // Unvisited areas count as a minute old, so they never crowd out busy ones.
    for (const t of this.tiles) t.at ||= Date.now() - MINUTE;
    for (let turn = 0; Date.now() - this.planesWanted < IDLE; turn++) {
      const started = Date.now(),
        t = this.next(turn);
      let pause = 1100; // adsb.fi allows one request per second
      t.at = started;
      try {
        const r = await fetch(
          `${this.env.ADSB_URL || "https://opendata.adsb.fi/api"}/v3/lat/${t.lat}/lon/${t.lon}/dist/250`,
          { signal: AbortSignal.timeout(9000) },
        );
        if (!r.ok) {
          await r.body?.cancel();
          if (r.status === 429) pause = 5000;
          throw Error("adsb.fi returned " + r.status);
        }
        const d = await r.json(),
          now = Date.now();
        t.count = 0;
        for (const a of d.ac) {
          if (a.alt_baro === "ground" || a.lat == null || a.seen_pos > 60)
            continue;
          t.count++;
          this.aircraft.set(a.hex, {
            at: now,
            item: [
              a.hex,
              (a.flight || "").trim(),
              a.desc || a.t || "",
              a.r || "",
              a.lat,
              a.lon,
              a.alt_baro ?? a.alt_geom ?? null,
              a.gs ?? 0,
              a.track ?? a.true_heading ?? 0,
              a.baro_rate ?? a.geom_rate ?? null,
              now - Math.round((a.seen_pos || 0) * 1000),
              a.category || "",
            ],
          });
        }
        this.planeError = null;
      } catch (e) {
        this.planeError = e.message;
      }
      await sleep(Math.max(50, started + pause - Date.now()));
    }
  }
}
