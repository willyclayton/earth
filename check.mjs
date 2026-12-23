// Feeds are replaced with fixtures, so this checks the app, not the providers.
import { PbfWriter } from "pbf";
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
async function open(layers, live, context) {
  context ??= await b.newContext({ viewport: { width: 800, height: 500 } });
  const p = await context.newPage();
  p.setDefaultTimeout(30000);
  p.errors = [];
  p.on("pageerror", (e) => p.errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error" && m.text().includes("THREE"))
      p.errors.push(m.text());
  });
  await p.route(/^https:/, (r) => r.abort());
  // Rows as the relay sends them.
  const plane = (id, age) => [
    id,
    id.toUpperCase(),
    "TEST JET",
    "N1",
    30,
    -40,
    35000,
    450,
    90,
    0,
    age,
  ];
  await p.route("**/relay/api/**", (r) =>
    live
      ? r.fulfill(json({ items: [plane("tst1", 1), plane("old1", 600)] }))
      : r.fulfill({ status: 502 }),
  );
  await p.route("https://ais.openwaters.io/**", (r) => {
    const url = r.request().url(),
      headers = { "Access-Control-Allow-Origin": "*" };
    if (!live) return r.fulfill({ status: 503, headers });
    if (url.endsWith("/vessels/9"))
      return r.fulfill(
        json({
          properties: { destination: "ROTTERDAM", draught: 12, length: 330 },
        }),
      );
    // One tanker, in the middle of tile 4/6/6: 33.8 N, 33.75 W.
    return r.fulfill({
      headers,
      contentType: "application/vnd.mapbox-vector-tile",
      body: url.includes("/tiles/4/6/6?") ? shipTile() : Buffer.alloc(0),
    });
  });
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
const tile = (p, k) => p.locator(`[data-layer=${k}]`);
const group = (p, g) => p.locator(`[data-group=${g}]`);
const until = (p, k, text) =>
  p.waitForFunction(
    ([k, text]) =>
      document
        .querySelector(`[data-layer=${k}] small`)
        .textContent.includes(text),
    [k, text],
  );
// A vector tile with one vessel, encoded as the Mapbox Vector Tile format.
function shipTile() {
  const pbf = new PbfWriter(),
    values = {
      mmsi: 9,
      name: "TOKYO TANKER",
      type: 80,
      sog: 14,
      cog: 90,
      age_s: 5,
      source: "station",
    };
  pbf.writeMessage(3, (_, l) => {
    l.writeVarintField(15, 2);
    l.writeStringField(1, "vessels");
    l.writeMessage(2, (_, f) => {
      f.writePackedVarint(
        2,
        Object.keys(values).flatMap((_, i) => [i, i]),
      );
      f.writeVarintField(3, 1);
      f.writePackedVarint(4, [9, 4096, 4096]);
    });
    for (const k of Object.keys(values)) l.writeStringField(3, k);
    for (const v of Object.values(values))
      l.writeMessage(4, (_, x) =>
        typeof v === "string"
          ? x.writeStringField(1, v)
          : x.writeVarintField(5, v),
      );
    l.writeVarintField(5, 4096);
  });
  return Buffer.from(pbf.finish());
}
async function working() {
  const p = await open(
    ["planes", "ships", "airports", "ports", "rail", "city", "daynight"],
    true,
  );
  // Old fixes and passenger ships are left out; worldwide and Baltic ships merge.
  await until(p, "planes", "1");
  await until(p, "ships", "2");
  await until(p, "airports", "3,");
  // Hovering a layer shows its count; the rest is behind the info button.
  assert.equal(await tile(p, "ships").isVisible(), false);
  await group(p, "Traffic").click();
  await tile(p, "ships").hover();
  await p.waitForFunction(() =>
    document.querySelector("#pop.on")?.innerText.match(/2\s+Cargo ships/),
  );
  await p.click("#about");
  await p.waitForFunction(() =>
    /2 cargo ships and tankers, not for navigation, updated/.test(
      document.querySelector("[data-info=ships]").innerText,
    ),
  );
  for (const [query, want] of [
    ["test cargo", /TEST CARGO[\s\S]*Cargo ship[\s\S]*Seen/],
    ["tokyo tanker", /TOKYO TANKER[\s\S]*Tanker[\s\S]*ROTTERDAM/],
    ["tst1", /TST1[\s\S]*TEST JET[\s\S]*35,000 ft/],
  ]) {
    await p.fill("#query", query);
    await p.click("#results button");
    // Voyage details arrive a moment after the card opens.
    await p.waitForFunction(
      (want) =>
        new RegExp(want).test(document.querySelector("#details").innerText),
      want.source,
    );
    assert.ok(await p.isVisible("#hero"));
  }
  await p.evaluate(() => document.activeElement.blur());
  await p.keyboard.press("Escape");
  assert.equal(await p.isVisible("#card"), false);
  // The city wins over the ship that shares its name.
  await p.fill("#query", "Tokyo");
  await p.click("#results button");
  assert.match(await p.innerText("#details"), /Tokyo/);
  assert.equal(await p.isVisible("#hero"), false);
  await p.setViewportSize({ width: 390, height: 600 });
  // One group is open at a time, and Escape closes it.
  await group(p, "Map").click();
  assert.equal(await tile(p, "ships").isVisible(), false);
  await tile(p, "daynight").click();
  assert.equal(await tile(p, "daynight").getAttribute("aria-pressed"), "false");
  await p.keyboard.press("Escape"); // the city's card
  await p.keyboard.press("Escape");
  assert.equal(await tile(p, "daynight").isVisible(), false);
  // Open search stays clear of the zoom buttons.
  await p.focus("#query");
  await p.waitForTimeout(500);
  const search = await p.locator("#search").boundingBox(),
    zoom = await p.locator("#zoom").boundingBox();
  assert.ok(search.x + search.width < zoom.x);
  assert.deepEqual(p.errors, []);
}
// One tap must be enough, and nothing may change before the tap completes.
async function touch() {
  const context = await b.newContext({
      viewport: { width: 390, height: 600 },
      hasTouch: true,
      isMobile: true,
    }),
    p = await open(["planes", "city"], true, context);
  await until(p, "planes", "1");
  await p.evaluate(() => {
    window.log = [];
    new MutationObserver(() => log.push("change")).observe(
      document.querySelector("#pop"),
      { childList: true, subtree: true },
    );
    for (const type of ["pointerenter", "pointerup"])
      document
        .querySelector("[data-layer=ships]")
        .addEventListener(type, () => log.push(type));
  });
  await group(p, "Traffic").tap();
  await tile(p, "ships").tap();
  assert.equal(await tile(p, "ships").getAttribute("aria-pressed"), "true");
  const log = await p.evaluate(() => window.log);
  assert.ok(
    !log
      .slice(log.indexOf("pointerenter"), log.indexOf("pointerup"))
      .includes("change"),
    log.join(),
  );
  // A finger that slides 8 pixels is still a tap on an airplane.
  await p.fill("#query", "tst1");
  await p.tap("#results button");
  await p.waitForSelector("#close");
  // The camera flies to the airplane and centers it.
  await p.waitForFunction(
    () => {
      const { x, y } = document.querySelector("#ring").getBoundingClientRect(),
        still = Math.hypot(x - window.x, y - window.y) < 0.5;
      [window.x, window.y] = [x, y];
      return still;
    },
    null,
    { polling: 1500 },
  );
  const [x, y] = await p.evaluate(() => [window.x, window.y]);
  await p.tap("#close");
  assert.equal(await p.isVisible("#card"), false);
  const cdp = await context.newCDPSession(p),
    finger = (type, x, y) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y }],
      });
  await finger("touchStart", x, y);
  await finger("touchMove", x + 6, y + 5);
  await finger("touchEnd");
  await p.waitForSelector("#card:not([hidden])");
  assert.match(await p.innerText("#details"), /TST1/);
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
  for (const k of keys) await until(p, k, "Offline");
  assert.equal(
    await group(p, "Traffic").locator("small").textContent(),
    "4 offline",
  );
  await group(p, "Traffic").click();
  await tile(p, "ships").click();
  assert.equal(await tile(p, "ships").locator("small").textContent(), "");
  assert.deepEqual(p.errors, []);
}
try {
  // Name checks to run only those: node check.mjs touch
  const checks = { working, offline, touch },
    names = process.argv.slice(2);
  await Promise.all(
    (names.length ? names : Object.keys(checks)).map((n) => checks[n]()),
  );
  console.log("Earth Machine checks passed");
} finally {
  await b.close();
}
