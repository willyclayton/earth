// Rebuilds app/public/ref/*.json: slow-changing geography, not live data.
import { mkdirSync, writeFileSync } from "node:fs";
const RAW = "https://raw.githubusercontent.com/";
const NE = RAW + "nvkelso/natural-earth-vector/master/geojson/";
const get = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw Error(r.status + " " + url);
  return r.text();
};
const json = async (url) => JSON.parse(await get(url));
const out = "app/public/ref/";
mkdirSync(out, { recursive: true });
const save = (name, data) => {
  const text = JSON.stringify(data);
  writeFileSync(out + name + ".json", text);
  console.log(name, data.length, (text.length / 1e6).toFixed(2) + " MB");
};
const r2 = (x) => Math.round(x * 100) / 100;
const r3 = (x) => Math.round(x * 1000) / 1000;

// Ramer-Douglas-Peucker, tolerance in degrees.
function simplify(pts, tol) {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a],
      dx = pts[b][0] - ax,
      dy = pts[b][1] - ay,
      len = Math.hypot(dx, dy);
    let best = tol,
      at = -1;
    for (let i = a + 1; i < b; i++) {
      const ex = pts[i][0] - ax,
        ey = pts[i][1] - ay;
      const d = len ? Math.abs(dx * ey - dy * ex) / len : Math.hypot(ex, ey);
      if (d > best) [best, at] = [d, i];
    }
    if (at > 0) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}
// Flat [lon, lat, lon, lat, ...] per line.
const lines = (features, tol) =>
  features
    .flatMap((f) =>
      f.geometry.type === "LineString"
        ? [f.geometry.coordinates]
        : f.geometry.coordinates,
    )
    .map((l) => simplify(l, tol).flatMap(([x, y]) => [r2(x), r2(y)]));

function csv(text) {
  const rows = [];
  let row = [],
    cell = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[i++];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "," || c === "\n") {
      row.push(cell);
      cell = "";
      if (c === "\n") {
        rows.push(row);
        row = [];
      }
    } else if (c !== "\r") cell += c;
  }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

save(
  "airports",
  csv(await get(RAW + "davidmegginson/ourairports-data/main/airports.csv"))
    .filter(
      (a) =>
        a.scheduled_service === "yes" &&
        a.iata_code &&
        /^(large|medium)_airport$/.test(a.type),
    )
    .map((a) => [
      a.icao_code || a.ident,
      a.iata_code,
      a.name,
      a.municipality,
      r3(+a.latitude_deg),
      r3(+a.longitude_deg),
      +(a.type === "large_airport"),
    ]),
);
save(
  "ports",
  (await json(NE + "ne_10m_ports.geojson")).features.map((f) => [
    f.properties.name,
    r3(f.geometry.coordinates[1]),
    r3(f.geometry.coordinates[0]),
    +(f.properties.scalerank <= 4),
  ]),
);
save(
  "labels",
  (await json(NE + "ne_50m_populated_places_simple.geojson")).features
    .map(({ properties: p, geometry: g }) => [
      p.name,
      r2(g.coordinates[1]),
      r2(g.coordinates[0]),
      p.pop_max,
    ])
    .sort((a, b) => b[3] - a[3]),
);
save(
  "rail",
  lines((await json(NE + "ne_10m_railroads.geojson")).features, 0.02),
);
save(
  "lanes",
  (
    await json(
      RAW + "newzealandpaul/Shipping-Lanes/main/data/Shipping_Lanes_v1.geojson",
    )
  ).features.map((f) => [f.properties.Type, lines([f], 0.03)]),
);

// Aircraft sweep: circles of 250 nautical miles covering the globe, weighted by
// nearby airports so the relay starts with the busiest airspace.
{
  const { readFileSync } = await import("node:fs");
  const airports = JSON.parse(readFileSync(out + "airports.json")),
    D = Math.PI / 180,
    tiles = [];
  const rows = Math.round(150 / 6.2);
  for (let i = 0; i <= rows; i++) {
    const lat = -70 + (i * 150) / rows,
      n = Math.max(3, Math.ceil((360 * Math.cos(lat * D)) / 7));
    for (let j = 0; j < n; j++) {
      const lon = -180 + ((j + (i % 2) / 2) * 360) / n;
      let w = 0;
      for (const a of airports)
        if (
          Math.sin(lat * D) * Math.sin(a[4] * D) +
            Math.cos(lat * D) *
              Math.cos(a[4] * D) *
              Math.cos((lon - a[5]) * D) >
          Math.cos(4.2 * D)
        )
          w += a[6] ? 12 : 2;
      tiles.push([Math.round(lat * 10) / 10, Math.round(lon * 10) / 10, w]);
    }
  }
  writeFileSync(
    "relay/tiles.js",
    "// Circles that cover every place aircraft are heard: [lat, lon, airport traffic].\n// Written by scripts/reference.mjs.\nexport default " +
      JSON.stringify(tiles) +
      ";\n",
  );
  console.log(
    "tiles",
    tiles.length,
    "with airports",
    tiles.filter((t) => t[2]).length,
  );
}
