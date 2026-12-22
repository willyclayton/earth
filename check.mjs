import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await b.newPage({ viewport: { width: 980, height: 700 } });
  p.setDefaultTimeout(60000);
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e);
    console.error(e);
  });
  p.on("console", (m) => {
    if (m.type() === "error" && m.text().includes("THREE")) {
      errors.push(m.text());
      console.log(m.text());
    }
  });
  await p.route(/^https:/, (r) => r.abort());
  await p.goto(process.env.URL || "http://127.0.0.1:3000", {
    waitUntil: "domcontentloaded",
  });
  await p.waitForFunction(
    () =>
      document.querySelector("#loading") &&
      getComputedStyle(document.querySelector("#loading")).opacity === "0",
  );
  async function snap(name) {
    if (process.env.SNAP)
      await p.screenshot({
        path: process.env.SNAP + "/" + name + ".jpg",
        quality: 92,
        timeout: 55000,
      });
  }
  await snap("overview");
  const click = async (selector) =>
    p
      .locator(selector)
      .first()
      .evaluate((el) => el.click());
  await click("#pause");
  await click("#mode");
  await click("#content button:nth-child(3)");
  assert.match(await p.innerText("#mode"), /Atmosphere/);
  await p.waitForTimeout(400);
  await click(".rail button");
  await snap("atmosphere");
  await click("#close");
  await click(".rail button:nth-child(5)");
  await click("#content button:nth-of-type(4)");
  await p.waitForTimeout(1800);
  await snap("inside");
  await click("#north");
  await click('[data-panel="Search"]');
  await p.fill("#query", "Tokyo");
  await p.waitForSelector("#results button");
  await click("#results button");
  assert.match(await p.innerText("#info"), /Tokyo/);
  await click("#calendar");
  await click("#content button:nth-of-type(4)");
  assert.match(await p.innerText("#info"), /Hurricane Ian/);
  await click("#north");
  await click("#auto");
  await p.waitForFunction(() =>
    document.querySelector("#info").textContent.includes("Blue Marble"),
  );
  await click("#auto");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(1800);
  await snap("mobile");
  assert.deepEqual(errors, []);
  console.log("Earth Machine checks passed");
} finally {
  await b.close();
}
