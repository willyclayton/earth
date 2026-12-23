// Aircraft in one circle of 250 nautical miles, from adsb.fi. Browsers cannot
// read adsb.fi themselves, because it does not send CORS headers.
import TILES from "../tiles.js";

const SOURCE = process.env.ADSB_URL || "https://opendata.adsb.fi/api";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let slot = 0;

const reply = (body, status = 200, cache = "no-store") =>
  Response.json(body, {
    status,
    headers: {
      "Access-Control-Allow-Origin": "https://willyclayton.github.io",
      "Access-Control-Expose-Headers": "Age",
      "Cache-Control": cache,
    },
  });

export async function GET(request) {
  // Only known circles, so this cannot be used as an open proxy.
  const query = new URL(request.url, "http://relay").searchParams.get("tile"),
    tile = /^\d{1,4}$/.test(query || "") && TILES[query];
  if (!tile) return reply({ error: "unknown tile" }, 400);
  // adsb.fi allows one request per second, shared by everybody watching.
  const now = Date.now();
  if (slot - now > 4000) return reply({ error: "busy" }, 429);
  slot = Math.max(now, slot + 1050);
  await sleep(slot - now);
  try {
    const r = await fetch(
      `${SOURCE}/v3/lat/${tile[0]}/lon/${tile[1]}/dist/250`,
      { signal: AbortSignal.timeout(9000) },
    );
    if (!r.ok)
      return reply(
        { error: "adsb.fi returned " + r.status },
        r.status === 429 ? 429 : 502,
      );
    const items = (await r.json()).ac
      .filter(
        (a) => a.alt_baro !== "ground" && a.lat != null && !(a.seen_pos > 60),
      )
      .map((a) => [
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
        Math.round(a.seen_pos || 0), // seconds since this position
      ]);
    return reply({ items }, 200, "public, max-age=0, s-maxage=8");
  } catch {
    return reply({ error: "adsb.fi did not answer" }, 502);
  }
}
