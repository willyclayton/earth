// Cloudflare Worker behind the globe: worldwide aircraft and ships for browsers.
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
  SHIP_AGE = 20 * MINUTE,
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
    if (
      request.method !== "GET" ||
      !["/planes", "/ships"].includes(url.pathname)
    )
      return new Response("Not found", { status: 404, headers });
    const hub = env.HUB.get(env.HUB.idFromName("globe")),
      q = url.searchParams,
      since = number(q.get("since"), 1e14) ?? 0;
    const body =
      url.pathname === "/planes"
        ? await hub.planes(
            number(q.get("lat"), 90),
            number(q.get("lon"), 180),
            since,
          )
        : await hub.ships(since);
    return Response.json(body, { headers });
  },
};

export class Hub extends DurableObject {
  aircraft = new Map();
  vessels = new Map(); // positions
  registry = new Map(); // mmsi > [type, name, destination, draught]
  changed = new Set();
  views = new Map();
  tiles = TILES.map(([lat, lon, w]) => ({ lat, lon, count: w, at: 0 }));
  planesWanted = 0;
  shipsWanted = 0;
  constructor(ctx, env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    sql.exec(
      "CREATE TABLE IF NOT EXISTS ship (mmsi INTEGER PRIMARY KEY, type INTEGER, name TEXT, destination TEXT, draught REAL)",
    );
    for (const r of sql.exec("SELECT * FROM ship"))
      this.registry.set(r.mmsi, [r.type, r.name, r.destination, r.draught]);
  }

  // Aircraft ---------------------------------------------------------------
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

  // Ships ------------------------------------------------------------------
  ships(since) {
    const now = Date.now();
    this.shipsWanted = now;
    if (!this.env.AISSTREAM_KEY)
      return { now, items: [], error: "no AISStream key" };
    if (!this.socket && now - (this.triedAt || 0) > 10000) this.listen();
    const items = [];
    for (const [id, v] of this.vessels)
      if (now - v[5] > SHIP_AGE) this.vessels.delete(id);
      else if (v[5] > since || v[6] > since) {
        const r = this.registry.get(id);
        if (r) items.push([id, ...v.slice(0, 6), ...r]);
      }
    return {
      now,
      items,
      error: this.vessels.size ? undefined : this.shipError,
    };
  }
  listen() {
    this.triedAt = Date.now();
    this.shipError = "connecting to AISStream";
    const ws = (this.socket = new WebSocket(
      this.env.AIS_URL || "wss://stream.aisstream.io/v0/stream",
    ));
    ws.binaryType = "arraybuffer";
    const text = new TextDecoder();
    ws.addEventListener("open", () =>
      ws.send(
        JSON.stringify({
          APIKey: this.env.AISSTREAM_KEY,
          BoundingBoxes: [
            [
              [-90, -180],
              [90, 180],
            ],
          ],
          FilterMessageTypes: ["PositionReport", "ShipStaticData"],
        }),
      ),
    );
    ws.addEventListener("message", ({ data }) => {
      try {
        this.hear(
          JSON.parse(typeof data === "string" ? data : text.decode(data)),
        );
      } catch {
        // Skip a message that does not parse.
      }
      if (Date.now() - (this.savedAt || 0) > MINUTE) this.save();
      if (Date.now() - this.shipsWanted > IDLE) ws.close(1000);
    });
    const end = () => {
      if (this.socket !== ws) return;
      this.socket = null;
      this.shipError = "AISStream closed the connection";
      this.save();
    };
    ws.addEventListener("close", end);
    ws.addEventListener("error", end);
  }
  hear(m) {
    if (m.error) this.shipError = "AISStream: " + m.error;
    const p = m.Message?.PositionReport,
      s = m.Message?.ShipStaticData,
      now = Date.now();
    if (
      p?.Valid &&
      Math.abs(p.Latitude) <= 90 &&
      Math.abs(p.Longitude) <= 180
    ) {
      const type = this.registry.get(p.UserID)?.[0];
      if (type !== undefined && !(type >= 70 && type < 90)) return;
      const old = this.vessels.get(p.UserID);
      // One update per ship every 15 seconds is plenty at this scale.
      if (old && now - old[5] < 15000) return;
      this.vessels.set(p.UserID, [
        p.Latitude,
        p.Longitude,
        p.Sog,
        p.Cog,
        p.TrueHeading,
        now,
        old?.[6] || 0,
      ]);
    } else if (s?.Valid) {
      const next = [
          s.Type,
          s.Name.replace(/[@\s]+$/, ""),
          s.Destination.replace(/[@\s]+$/, ""),
          s.MaximumStaticDraught,
        ],
        old = this.registry.get(s.UserID);
      if (old && next.every((x, i) => x === old[i])) return;
      this.registry.set(s.UserID, next);
      this.changed.add(s.UserID);
      const v = this.vessels.get(s.UserID);
      if (v && !(s.Type >= 70 && s.Type < 90)) this.vessels.delete(s.UserID);
      else if (v) v[6] = now;
    }
  }
  // Remember cargo ship details, so a restart does not wait for them again.
  save() {
    this.savedAt = Date.now();
    this.ctx.storage.transactionSync(() => {
      for (const id of this.changed) {
        const r = this.registry.get(id);
        if (r[0] >= 70 && r[0] < 90)
          this.ctx.storage.sql.exec(
            "INSERT OR REPLACE INTO ship VALUES (?, ?, ?, ?, ?)",
            id,
            ...r,
          );
      }
    });
    this.changed.clear();
  }
}
