// Cloudflare Worker: passes aircraft positions from adsb.fi to the site.
// adsb.fi sends no CORS header, so browsers cannot read it directly.
const SITES = ["https://willyclayton.github.io", "http://localhost:3000"];
export default {
  async fetch(request) {
    const origin = request.headers.get("Origin");
    const headers = {
      "Access-Control-Allow-Origin": SITES.includes(origin) ? origin : SITES[0],
      Vary: "Origin",
    };
    const m = /^\/(-?\d{1,2}(?:\.\d+)?)\/(-?\d{1,3}(?:\.\d+)?)$/.exec(
      new URL(request.url).pathname,
    );
    if (
      request.method !== "GET" ||
      !m ||
      Math.abs(m[1]) > 90 ||
      Math.abs(m[2]) > 180
    )
      return new Response("Use /latitude/longitude", { status: 400, headers });
    // Whole degrees, so nearby visitors share the 10 second cache.
    const r = await fetch(
      `https://opendata.adsb.fi/api/v3/lat/${Math.round(m[1])}/lon/${Math.round(m[2])}/dist/250`,
      {
        cf: {
          cacheTtlByStatus: { "200-299": 10, "400-599": 0 },
          cacheEverything: true,
        },
      },
    );
    return new Response(r.body, {
      status: r.status,
      headers: {
        ...headers,
        "Content-Type": "application/json",
        "Cache-Control": "max-age=5",
      },
    });
  },
};
