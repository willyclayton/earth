// Feeds are replaced with fixtures, so this checks the app, not the providers.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({
  executablePath: process.env.CHROMIUM || undefined,
  args: ["--enable-unsafe-swiftshader"],
});
const now = Date.now(),
  json = (body) => ({
    json: body,
    headers: { "Access-Control-Allow-Origin": "*" },
  });
const ship = (mmsi, timestampExternal) => ({
  mmsi,
  geometry: { coordinates: [20, 59] },
  properties: { sog: 10, cog: 90, heading: 90, timestampExternal },
});
async function open(layers, live) {
  const p = await b.newPage({ viewport: { width: 1000, height: 700 } });
  p.setDefaultTimeout(30000);
  p.errors = [];
  p.on("pageerror", (e) => p.errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error" && m.text().includes("THREE"))
      p.errors.push(m.text());
  });
  await p.route(/^https:/, (r) => r.abort());
  await p.route("**/planes/**", (r) =>
    live
      ? r.fulfill(
          json({
            ac: [
              {
                hex: "a1",
                flight: "TST1 ",
                lat: 30,
                lon: -40,
                alt_baro: 35000,
                gs: 450,
                track: 90,
                seen_pos: 1,
              },
              {
                hex: "a2",
                flight: "OLD1",
                lat: 31,
                lon: -40,
                alt_baro: 35000,
                seen_pos: 600,
              },
              {
                hex: "a3",
                flight: "GND1",
                lat: 32,
                lon: -40,
                alt_baro: "ground",
                seen_pos: 1,
              },
            ],
          }),
        )
      : r.fulfill({ status: 502 }),
  );
  if (live) {
    await p.route("**/ais/v1/vessels", (r) =>
      r.fulfill(
        json([
          { mmsi: 1, name: "TEST CARGO", shipType: 70, draught: 50 },
          { mmsi: 2, name: "OLD CARGO", shipType: 70 },
          { mmsi: 3, name: "FERRY", shipType: 60 },
        ]),
      ),
    );
    await p.route("**/ais/v1/locations*", (r) =>
      r.fulfill(
        json({
          features: [ship(1, now), ship(2, now - 3600000), ship(3, now)],
        }),
      ),
    );
  }
  await p.addInitScript(
    (l) => localStorage.setItem("layers", JSON.stringify(l)),
    layers,
  );
  await p.goto(process.env.URL || "http://127.0.0.1:3000");
  await p.waitForSelector("#loading.done", { state: "attached" });
  return p;
}
const row = (p, k) => p.locator(`.layer:has([data-layer=${k}]) small`);
const until = (p, k, text) =>
  p.waitForFunction(
    ([k, text]) =>
      document
        .querySelector(`.layer:has([data-layer=${k}]) small`)
        .textContent.includes(text),
    [k, text],
  );
async function working() {
  const p = await open(
    ["planes", "ships", "airports", "ports", "rail", "city", "daynight"],
    true,
  );
  // Old fixes, aircraft on the ground and passenger ships are left out.
  await until(p, "planes", "1 airborne");
  await until(p, "ships", "1 ships");
  await until(p, "airports", "with scheduled flights");
  await p.fill("#query", "test cargo");
  await p.click("#results button");
  assert.match(
    await p.innerText("#card"),
    /TEST CARGO[\s\S]*Cargo ship[\s\S]*5 m/,
  );
  await p.keyboard.press("Escape");
  assert.equal(await p.isVisible("#card"), false);
  await p.fill("#query", "Tokyo");
  await p.click("#results button");
  assert.match(await p.innerText("#card"), /Tokyo/);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.click("#fold");
  assert.ok(await p.isVisible("#layers"));
  assert.deepEqual(p.errors, []);
}
async function offline() {
  const keys = [
    "planes",
    "ships",
    "trains",
    "satellites",
    "temperature",
    "precipitation",
    "wind",
    "clouds",
  ];
  const p = await open(keys, false);
  for (const k of keys) await until(p, k, "No live data");
  await p.uncheck("[data-layer=ships]");
  assert.equal(await row(p, "ships").textContent(), "");
  assert.deepEqual(p.errors, []);
}
try {
  await Promise.all([working(), offline()]);
  console.log("Earth Machine checks passed");
} finally {
  await b.close();
}
