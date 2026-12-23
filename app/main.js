import "./style.css";
import {
  createElement,
  Plus,
  Minus,
  LocateFixed,
  X,
  Search,
  Info,
  Compass,
  Layers,
  Focus,
  Maximize,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  EyeOff,
  Eye,
  Scan,
  Mountain,
  Plane,
  Ship,
  TrainFront,
  Satellite,
} from "lucide";
import {
  view,
  render,
  resize,
  inset,
  shortcut,
  wrap,
  camera,
  project,
  unproject,
  vec,
  geo,
  BASE,
} from "./world";
import { where } from "./markers";
import * as L from "./layers";
import { route, voyage } from "./feeds";
import { Stage } from "./stage";

const $ = (s) => document.querySelector(s);
const icon = (i) => createElement(i).outerHTML;
const esc = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
const ago = (t) => {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  return s < 90
    ? s + " s ago"
    : s < 5400
      ? Math.round(s / 60) + " min ago"
      : Math.round(s / 3600) + " h ago";
};
const utc = (t) => new Date(t).toISOString().slice(11, 16) + " UTC";

const still = matchMedia("(prefers-reduced-motion: reduce)");
const icons = {
  Plus,
  Minus,
  LocateFixed,
  Compass,
  Layers,
  Focus,
  Maximize,
  ChevronLeft,
  ChevronRight,
  Play,
  EyeOff,
  Eye,
  Scan,
  Mountain,
  X,
};
const symbols = {
  planes: Plane,
  ships: Ship,
  trains: TrainFront,
  satellites: Satellite,
};
for (const el of document.querySelectorAll("[data-icon]"))
  el.innerHTML = icon(icons[el.dataset.icon]);
const gallery = [
  ["Earth", "1614730321146-b6fa6a46bcb4", 28, 26, 1, "city"],
  [
    "Flights",
    "1436491865332-7a61a109cc05",
    47,
    5,
    1.52,
    "planes airports city",
  ],
  [
    "Storms",
    "1534088568595-a066f410bcda",
    31,
    -77,
    1.3,
    "clouds precipitation wind city",
  ],
  ["Oceans", "1518837695005-2083093ee35b", 19, 68, 1.3, "ships ports city"],
  ["Orbit", "iss056e201225", 15, -32, 0.74, "satellites city daynight"],
  ["Night", "1451187580459-43490279c0fa", 41, 25, 1.42, "city"],
  ["Rail", "1474487548417-781cb71495f3", 41, -80, 2.13, "trains rail city"],
  ["Heat", "1470252649378-9c29740c9fa8", 18, 25, 1.05, "temperature city"],
  ["Moon", "1522030299830-16b8d3d049fe", 8, 0, 1, ""],
];
let auto = false,
  tourAt = 0,
  sceneIndex = 0,
  closeRange = false;
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem("layers"));
  } catch {
    return null;
  }
})();
function save() {
  try {
    localStorage.setItem("layers", JSON.stringify([...L.enabled]));
  } catch {}
}
const art = {}; // the dock's 3D scene per layer
function toggle(k, on) {
  L.toggle(k, on);
  art[k].on = on;
  document
    .querySelector('[data-layer="' + k + '"]')
    .setAttribute("aria-pressed", on);
}
// The dock: layers in three groups, one open at a time, each a live 3D scene.
const groups = {
  Traffic: ["planes", "ships", "trains", "satellites"],
  Weather: ["clouds", "precipitation", "wind", "temperature"],
  Map: ["daynight", "city", "airports", "ports", "rail"],
};
$("#groups").innerHTML = Object.keys(groups)
  .map(
    (g) =>
      `<button class="group" data-group="${g}" aria-controls="group-${g}"><span>${g}</span><small></small></button>`,
  )
  .join("");
$("#dock").insertAdjacentHTML(
  "beforeend",
  Object.entries(groups)
    .map(
      ([g, keys]) =>
        `<div class="shelf" id="group-${g}" role="group" aria-label="${g} layers">` +
        keys
          .map((k) => {
            const l = L.layers[k];
            return `<button class="tile" data-layer="${k}" style="--c:${l.color}" aria-label="${l.name}"><span class="art"></span><span>${l.short || l.name}</span><small></small></button>`;
          })
          .join("") +
        "</div>",
    )
    .join(""),
);
const tiles = [...document.querySelectorAll(".tile")],
  groupButtons = [...document.querySelectorAll(".group")],
  stage = new Stage($("#stage"));
for (const el of tiles) {
  const box = el.querySelector(".art");
  // Hidden art has no width, so its scene is not drawn.
  art[el.dataset.layer] = stage.add(el.dataset.layer, () =>
    box.offsetWidth
      ? {
          x: box.offsetLeft,
          y: box.offsetTop,
          w: box.offsetWidth,
          h: box.offsetHeight,
        }
      : null,
  );
}
function openGroup(g) {
  for (const el of groupButtons) {
    const on = el.dataset.group === g;
    el.setAttribute("aria-expanded", on);
    $("#group-" + el.dataset.group).hidden = !on;
  }
  sizeDock();
}
function sizeDock() {
  const { clientWidth: w, clientHeight: h } = $("#dock");
  if (w) stage.resize(w, h);
}
for (const el of groupButtons) el.onclick = () => openGroup(el.dataset.group);
openGroup("Traffic");
for (const el of tiles) {
  const k = el.dataset.layer;
  el.onclick = () => {
    stopTour();
    if (view.preset === "Moon") go(28, 26, 1);
    view.preset = "Custom";
    sceneIndex = -1;
    markScene();
    toggle(k, !L.enabled.has(k));
    save();
    status();
    legend();
    if (L.enabled.has(k)) pop(k);
    else if (popped === k) pop(null);
  };
  el.onpointerenter = (e) => {
    if (e.pointerType !== "mouse") return;
    art[k].hover = true;
    pop(k);
  };
  el.onpointerleave = () => (art[k].hover = false);
  el.onfocus = () => {
    if (el.matches(":focus-visible")) pop(k);
  };
}
function setLayers(list) {
  for (const k in L.layers) toggle(k, list.includes(k));
}
if (Array.isArray(saved)) {
  view.preset = "Custom";
  sceneIndex = -1;
  setLayers(saved);
} else setLayers(["city"]);
const thumbs = gallery
  .map(
    ([title, file], idx) =>
      '<button class="scene" data-scene="' +
      idx +
      '"><img alt="" src="' +
      BASE +
      "scenes/" +
      file +
      '.jpg"><span>' +
      title +
      "</span></button>",
  )
  .join("");
$("#scenes").innerHTML = $("#all").innerHTML = thumbs;
for (const el of document.querySelectorAll(".scene"))
  el.onclick = () => choose(+el.dataset.scene);
function markScene() {
  for (const el of document.querySelectorAll(".scene")) {
    const current = +el.dataset.scene === sceneIndex;
    el.setAttribute("aria-pressed", current);
    if (current && el.parentNode.id === "scenes")
      el.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        behavior: still.matches ? "instant" : "smooth",
      });
  }
}
markScene();
function stopTour() {
  if (!auto) return;
  auto = false;
  $("#auto b").innerHTML = icon(Play);
  $("#auto span").textContent = "Autopilot";
}
function choose(i, touring = false) {
  if (!touring) stopTour();
  deselect();
  dismiss();
  pop(null);
  sceneIndex = (i + gallery.length) % gallery.length;
  const [title, , lat, lon, z, keys] = gallery[sceneIndex];
  closeRange = false;
  view.preset = title;
  setLayers(keys.split(" "));

  markScene();
  status();
  legend();
  go(lat, lon, z, still.matches ? 1000 : touring ? 1.1 : 3.8);
}
$("#prev").onclick = () => choose(sceneIndex < 0 ? 0 : sceneIndex - 1);
$("#next").onclick = () => choose(sceneIndex + 1);
$("#north").onclick = $(".brand").onclick = () => choose(0);
$("#auto").onclick = () => {
  if (auto) return stopTour();
  auto = true;
  $("#auto b").innerHTML = icon(Pause);
  $("#auto span").textContent = "Pause tour";
  tourAt = performance.now();
  choose(0, true);
};
function hide() {
  const hidden = document.body.classList.toggle("immersive");
  $("#show").hidden = !hidden;
}
$("#hide").onclick = $("#show").onclick = hide;
$("#full").onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    hide();
  }
};
function dismiss() {
  for (const el of document.querySelectorAll(".tray,#info,#dock"))
    el.hidden = true;
  if (document.body.classList.contains("docked")) {
    document.body.classList.remove("docked");
    layout();
  }
  for (const b of document.querySelectorAll(".tabs button,#about")) {
    b.setAttribute("aria-expanded", "false");
    b.classList.toggle("selected", b.id === "explore");
  }
  $("#results").innerHTML = "";
}
dismiss();
for (const [button, id] of [
  ["explore", "gallery"],
  ["layers", "dock"],
  ["follow", "track"],
  ["about", "info"],
]) {
  const el = $("#" + button);
  el.onclick = () => {
    const show = $("#" + id).hidden;
    dismiss();
    pop(null);
    stopTour();
    if (!show) return;
    deselect();
    if (id === "track") trackList();
    $("#" + id).hidden = false;
    if (id === "dock") {
      document.body.classList.add("docked");
      layout();
    }
    $("#explore").classList.remove("selected");
    el.classList.add("selected");
    el.setAttribute("aria-expanded", "true");
  };
}
$("#live").onclick = () => $("#about").click();
for (const el of document.querySelectorAll(".heading button"))
  el.onclick = dismiss;
$("#query").onfocus = () => {
  dismiss();
  stopTour();
};
function trackList() {
  const root = $("#tracks");
  const options = L.nearby(view.lat, view.lon);
  if (!options.length) {
    const k = ["planes", "ships", "satellites", "trains"].find((k) =>
      L.enabled.has(k),
    );
    const message = k
      ? L.layers[k].name +
        " · " +
        (L.state[k]?.error
          ? "Feed unavailable"
          : L.state[k]?.busy
            ? "Loading…"
            : "No positions reported")
      : "";
    if (root.dataset.empty === message) return;
    root.dataset.empty = message;
    root.innerHTML = "<small>Select a live feed</small>";
    for (const [idx, k] of [
      [1, "planes"],
      [3, "ships"],
      [4, "satellites"],
      [6, "trains"],
    ]) {
      const button = document.createElement("button");
      button.innerHTML = icon(symbols[k]) + L.layers[k].name;
      button.onclick = () => {
        choose(idx);
        $("#follow").click();
      };
      root.append(button);
    }
    if (k)
      root.insertAdjacentHTML("beforeend", "<small>" + message + "</small>");
    return;
  }
  delete root.dataset.empty;
  root.innerHTML = "";
  for (const { k, item, km } of options) {
    const button = document.createElement("button");
    button.innerHTML =
      icon(symbols[k]) +
      "<span>" +
      esc(describe[k](item)[0]) +
      '</span><small class="distance">' +
      number(km) +
      " km</small>";
    button.onclick = () => {
      dismiss();
      const current = L.latest(k, item);
      if (!current) return;
      go(...geo(where(current)), k === "satellites" ? 1.7 : 6, 2.8);
      select(k, current, true);
    };
    root.append(button);
  }
}
$("#scenes").addEventListener(
  "wheel",
  (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX))
      $("#scenes").scrollLeft += e.deltaY;
  },
  { passive: true },
);
const number = (x) => x.toLocaleString("en-US");
// Text lives in one panel, opened with the info button.
$("#info").innerHTML = Object.entries(L.layers)
  .map(
    ([k, l]) =>
      `<p data-info="${k}"><b style="color:${l.color}">${l.name}</b> <span></span> <a href="${l.source[1]}" target="_blank" rel="noopener">${l.source[0]}</a></p>`,
  )
  .join("");
$("#info").insertAdjacentHTML(
  "afterbegin",
  "<h3>Sources</h3><p>Earth uses cinematic lighting, decorative orbits and a cloud texture. Orbit and Storms use live feeds. Night uses a fixed city lights map. Regional imagery from NASA GIBS.</p>",
);
const write = (el, text) => el.textContent !== text && (el.textContent = text);
function status() {
  for (const el of tiles) {
    const k = el.dataset.layer,
      s = L.state[k],
      on = L.enabled.has(k),
      bad = on && !!s?.error;
    write(
      el.lastElementChild,
      bad ? "Offline" : on && s?.n != null ? number(s.n) : "",
    );
    el.classList.toggle("bad", bad);
    el.classList.toggle("busy", on && !bad && !s?.text);
    let text = "Loading.";
    if (bad) text = "No live data: " + s.error + ". Trying again.";
    else if (s?.text) {
      text = (s.n != null ? number(s.n) + " " : "") + s.text;
      if (s.valid) text += " " + utc(s.valid);
      if (s.time) text += ", updated " + ago(s.time);
      text += ".";
    }
    const row = $(`[data-info=${k}]`);
    row.hidden = !on;
    write(row.children[1], text);
  }
  for (const el of groupButtons) {
    const on = groups[el.dataset.group].filter((k) => L.enabled.has(k)),
      bad = on.filter((k) => L.state[k]?.error).length;
    el.classList.toggle("bad", bad > 0);
    write(
      el.lastElementChild,
      bad ? bad + " offline" : on.length ? on.length + " on" : "Off",
    );
  }
  for (const a of $("#credit").children)
    a.hidden = !L.enabled.has(a.dataset.for);
}

// A big number rises over the globe for the layer just picked, counting up.
let popped = null,
  popUntil = 0,
  shown = 0;
function pop(k) {
  // Leave open panels readable on a small screen.
  if (innerWidth < 720 && !($("#card").hidden && $("#info").hidden)) k = null;
  popped = k;
  shown = 0;
  popUntil = performance.now() + 2600;
  $("#pop").classList.toggle("on", !!k);
  if (!k) return;
  $("#pop").style.setProperty("--c", L.layers[k].color);
  write($("#pop b"), "");
  write($("#pop span"), L.layers[k].name);
}
function drawPop(now, dt) {
  if (!popped) return;
  const n = L.enabled.has(popped) ? L.state[popped]?.n : null;
  if (n != null && !L.state[popped].error) {
    // Hold the pop-up until its number has had time to be read.
    if (!shown) popUntil = now + 2600;
    shown = still.matches ? n : shown + (n - shown) * (1 - Math.exp(-dt * 7));
    if (n - shown < 1) shown = n;
    write($("#pop b"), number(Math.max(1, Math.round(shown))));
  }
  if (now > popUntil) pop(null);
}
function legend() {
  const bar = (name, low, high, colors) =>
    `<div role="img" aria-label="${name}, ${low} to ${high}"><span>${low}</span><i style="background:linear-gradient(90deg,${colors})"></i><span>${high}</span></div>`;
  $("#legend").innerHTML = [
    [
      "temperature",
      "-45",
      "40 °C",
      "#5c298c,#2945bf 17%,#2e9eed 33%,#9ee3ed 48%,#6bc773 60%,#f5d957 72%,#f27a2b 85%,#b3141f",
    ],
    [
      "precipitation",
      "0.1",
      "20+ mm/h",
      "#268cff,#1af2bf 35%,#ffd933 65%,#ff3340",
    ],
    ["wind", "0", "110+ km/h", "#59bfff,#bffff2 35%,#ffdb73 68%,#ff5966"],
  ]
    .filter(([k]) => L.enabled.has(k))
    .map(([k, ...rest]) => bar(L.layers[k].name, ...rest))
    .join("");
}
legend();

// Details card
let selected, following;
const hero = new Stage($("#hero"));
hero.kind = null;
function pose(kind) {
  if (hero.kind === kind) return;
  hero.kind = kind;
  hero.items = [];
  $("#hero").hidden = !kind;
  if (!kind) return;
  hero.resize($("#hero").clientWidth, $("#hero").clientHeight);
  hero.add(kind, () => ({ x: 0, y: 0, w: hero.w, h: hero.h }));
}
function card(title, sub, rows, kind = null) {
  $("#info").hidden = true;
  $("#about").setAttribute("aria-expanded", false);
  if ($("#card").hidden) {
    $("#card").hidden = false;
    if (innerWidth < 720) pop(null);
  }
  pose(kind);
  $("#details").innerHTML =
    `<h2>${esc(title)}</h2><p>${esc(sub)}</p><dl>` +
    rows
      .filter(([, v]) => v != null && v !== "" && !/NaN|undefined/.test(v))
      .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`)
      .join("") +
    "</dl>";
}
// These buttons stay put while the text around them refreshes every second, so
// a tap can never land on one that was just replaced.
$("#close").innerHTML = icon(X);
$("#close").onclick = deselect;
function deselect() {
  selected = following = null;
  L.showRoute(null);
  $("#card").hidden = true;
}
const n = (x, unit, digits = 0) =>
  x == null || Number.isNaN(x)
    ? null
    : x.toLocaleString("en-US", { maximumFractionDigits: digits }) + " " + unit;
const place = (lat, lon) =>
  `${Math.abs(lat).toFixed(2)}° ${lat < 0 ? "S" : "N"}, ${Math.abs(lon).toFixed(2)}° ${lon < 0 ? "W" : "E"}`;
const describe = {
  planes: (i) => [
    i.callsign || i.registration || i.id,
    i.model || "Aircraft",
    [
      ["Route", i.route],
      ["Altitude", n(i.feet, "ft")],
      ["Speed", n(i.speed * 1.94384, "kn")],
      ["Seen", ago(i.time)],
    ],
  ],
  ships: (i) => [
    i.name || "MMSI " + i.id,
    i.type >= 80 ? "Tanker" : "Cargo ship",
    [
      ["To", i.destination],
      ["Speed", n(i.knots, "kn", 1)],
      ["Length", n(i.length, "m")],
      ["Built", i.built],
      ["Seen", ago(i.time)],
    ],
  ],
  trains: (i) => [
    i.name,
    i.operator,
    [
      ["From", i.from],
      ["To", i.to],
      ["Speed", n(i.kmh, "km/h")],
      ["Seen", ago(i.time)],
    ],
  ],
  satellites: (i) => [
    i.name,
    i.kind,
    [
      ["Altitude", n(i.km, "km")],
      ["Over", place(i.lat, i.lon)],
      ["Orbit data", ago(i.epoch)],
    ],
  ],
  clouds: (i) => [
    i.name,
    "Active storm",
    [
      ["Wind", i.wind ? n(i.wind, i.unit) : null],
      ["Seen", ago(i.time)],
    ],
  ],
  airports: (i) => [i.name, i.city, [["Codes", i.iata + " / " + i.icao]]],
  ports: (i) => [i.name, "Port", []],
};
const shape = (k, i) =>
  k === "satellites" && i.name.startsWith("ISS") ? "station" : k;
function select(k, item, follow) {
  deselect();
  selected = { k, item };
  following = follow && L.layers[k].every;
  card(...describe[k](item), shape(k, item));
  if (k === "ships")
    voyage(item.id).then((more) => {
      if (!more || selected?.item?.id !== item.id) return;
      selected.more = more;
      refreshCard();
    });
  if (k === "planes" && item.callsign)
    route(item.callsign).then(async (codes) => {
      if (!codes || selected?.item.id !== item.id) return;
      const table = await L.airportsByCode();
      if (selected?.item.id !== item.id) return;
      const stops = codes.map((c) => table.get(c));
      // Callsigns get reused, so only trust a leg the aircraft is really near.
      const here = vec(item.lat, item.lon);
      let leg,
        best = 1.15;
      for (let i = 1; i < stops.length; i++) {
        const [a, b] = [stops[i - 1], stops[i]];
        if (!a || !b) continue;
        const from = vec(a[4], a[5]),
          to = vec(b[4], b[5]);
        const detour =
          (from.angleTo(here) + here.angleTo(to) - 0.02) / from.angleTo(to);
        if (detour < best) [best, leg] = [detour, [a, b]];
      }
      if (!leg) return;
      selected.route = leg.map((a) => a[1]).join(" to ");
      L.showRoute(leg.map((a) => [a[4], a[5]]));
      refreshCard();
    });
}
function refreshCard() {
  if (!selected) return;
  if (selected.k === "place")
    return showPlace(selected.lat, selected.lon, selected.title);
  const now = L.latest(selected.k, selected.item);
  if (!now || !L.enabled.has(selected.k)) return deselect();
  selected.item = now;
  now.route = selected.route;
  for (const [k, v] of Object.entries(selected.more || {}))
    now[k] = v ?? now[k];
  card(...describe[selected.k](now), shape(selected.k, now));
}
function showPlace(lat, lon, title) {
  const w = L.conditions(lat, lon);
  if (!title && !Object.keys(w).length) return deselect();
  selected = { k: "place", lat, lon, title };
  card(
    title || place(lat, lon),
    title ? place(lat, lon) : w.radar ? "NOAA radar and model" : "NOAA model",
    [
      [
        "Temperature",
        w.temperature == null
          ? null
          : `${n(w.temperature, "°C")} / ${n(w.temperature * 1.8 + 32, "°F")}`,
      ],
      [
        (w.snow ? "Snow (as water)" : "Rain") + (w.radar ? ", radar" : ""),
        w.rain == null ? null : w.rain < 0.1 ? "None" : n(w.rain, "mm/h", 1),
      ],
      [
        "Wind",
        w.wind == null
          ? null
          : `${n(w.wind * 3.6, "km/h")} from ${["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(w.from / 45) % 8]}`,
      ],
      ["Cloud cover", n(w.cloud, "%")],
    ],
  );
}

// Search: live objects first, then cities.
const fold = (s) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
let cities;
let moved = 0;
function go(lat, lon, zoom, pace = 6) {
  view.pace = pace;
  moved = performance.now();
  Object.assign(view, {
    goalLat: Math.max(-89, Math.min(89, lat)),
    goalLon: lon,
  });
  if (zoom) view.goalZoom = zoom;
}
$("#query").oninput = async (e) => {
  const q = fold(e.target.value.trim()),
    box = $("#results");
  if (q.length < 2) return (box.innerHTML = "");
  cities ??= fetch(BASE + "cities.json").then((r) => r.json());
  const list = await cities;
  if (fold(e.target.value.trim()) !== q) return;
  const found = L.find(q, fold).map(({ k, item }) => ({
    label: describe[k](item)[0],
    note: describe[k](item)[1],
    run() {
      go(
        item.lat,
        item.lon,
        Math.max(view.goalZoom, k === "satellites" ? 1.5 : 7),
        2.2,
      );
      select(k, item, true);
    },
  }));
  const seen = new Set(),
    exact = [];
  for (const [city, country, lat, lon] of list
    .filter(([c]) => fold(c).startsWith(q))
    .sort((a, b) => a[0].length - b[0].length)) {
    if (found.length >= 8) break;
    if (seen.has(city + country)) continue;
    seen.add(city + country);
    // A city typed in full comes before ships that share its name.
    (fold(city) === q ? exact : found).push({
      label: city,
      note: country,
      run() {
        if (view.preset === "Moon") choose(0);
        go(lat, lon, 6.6, 2.6);
        deselect();
        showPlace(lat, lon, city);
      },
    });
  }
  found.unshift(...exact);
  box.innerHTML =
    found
      .map(
        (f) =>
          `<button><span>${esc(f.label)}</span><small>${esc(f.note)}</small></button>`,
      )
      .join("") ||
    "<p>Nothing found. Flights, ships and trains only appear while their layer is on.</p>";
  [...box.querySelectorAll("button")].forEach((b, i) => {
    b.onclick = () => {
      box.innerHTML = "";
      e.target.value = "";
      e.target.blur();
      found[i].run();
    };
  });
};
$("#query").onkeydown = (e) => {
  if (e.key === "Enter") $("#results button")?.click();
};

const landmarks = [
  ["London", 51.5, -0.12],
  ["Cairo", 30.05, 31.25],
  ["Dubai", 25.2, 55.27],
  ["Lagos", 6.5, 3.38],
  ["Nairobi", -1.3, 36.8],
  ["Tokyo", 35.68, 139.7],
  ["New York", 40.71, -74],
  ["Chicago", 41.88, -87.63],
  ["Los Angeles", 34, -118],
  ["Sydney", -33.87, 151.2],
  ["Rio de Janeiro", -22.9, -43.2],
  ["Singapore", 1.3, 103.8],
  ["Beijing", 39.9, 116.4],
  ["Honolulu", 21.3, -157.86],
  ["Cape Town", -33.92, 18.42],
];
const craters = [
  ["Apollo 11", 0.674, 23.473],
  ["Copernicus", 9.62, -20.08],
  ["Tycho", -43.31, -11.36],
  ["Sea of Serenity", 28, 17.5],
  ["Plato", 51.6, -9.3],
];
function visit(c) {
  stopTour();
  dismiss();
  deselect();
  go(c[1], c[2], view.preset === "Moon" ? 3 : 6.6, 3.2);
  showPlace(c[1], c[2], c[0]);
}
const tags = [...landmarks, ...craters].map((c) => {
  const el = document.createElement("button");
  el.className = "tag" + (craters.includes(c) ? " named" : "");
  el.innerHTML = "<span>" + c[0] + "</span>";
  el.onclick = () => visit(c);
  $("#labels").append(el);
  return { el, c, v: vec(c[1], c[2]) };
});
function drawPlaces() {
  const moon = view.preset === "Moon",
    occupied = [];
  for (const { el, c, v } of tags) {
    el.hidden = true;
    if (
      moon
        ? !craters.includes(c)
        : view.preset !== "Earth" || view.zoom > 1.7 || !landmarks.includes(c)
    )
      continue;
    if (v.dot(camera.position) < 1 + 0.12 * (camera.position.length() - 1))
      continue;
    const xy = project(v);
    if (!xy) continue;
    const [x, y] = xy;
    if (
      x < 20 ||
      x > innerWidth - (moon ? 90 : 30) ||
      y < inset.top ||
      y > innerHeight - inset.bottom ||
      occupied.some((p) => Math.hypot(p[0] - x, p[1] - y) < 60)
    )
      continue;
    occupied.push(xy);
    el.hidden = false;
    el.style.transform = "translate3d(" + (x - 8) + "px," + (y - 14) + "px,0)";
  }
}
// City labels
const pool = Array.from({ length: 34 }, () => {
  const el = document.createElement("span");
  el.hidden = true;
  $("#labels").append(el);
  return el;
});
function drawLabels() {
  let used = 0;
  if (L.enabled.has("city") && view.zoom > 1.7) {
    const boxes = L.modelLocations().map(([x, y]) => [x - 16, y, 32]),
      floor = 7e6 / view.zoom ** 2;
    for (const c of L.labels) {
      if (used === pool.length || c[3] < floor) break;
      const s = project((c.v ??= vec(c[1], c[2], 1.001)));
      if (!s || s[1] < inset.top || s[1] > innerHeight - inset.bottom - 10)
        continue;
      const w = c[0].length * 6.6 + 26,
        [x, y] = s;
      if (
        x + w > innerWidth - 10 ||
        boxes.some(
          (b) => Math.abs(b[1] - y) < 27 && x < b[0] + b[2] && b[0] < x + w,
        )
      )
        continue;
      boxes.push([x, y, w]);
      const el = pool[used++];
      el.hidden = false;
      if (el.textContent !== c[0]) {
        el.textContent = c[0];
        el.onclick = () => visit(c);
      }
      el.style.transform = `translate(${x + 5}px,${y - 8}px)`;
    }
  }
  for (; used < pool.length; used++) pool[used].hidden = true;
}

// Camera controls
const zoom = (f) => {
  stopTour();
  view.pace = 8;
  view.goalZoom = Math.max(
    0.45,
    Math.min(view.preset === "Moon" ? 5 : 30, view.goalZoom * f),
  );
};
$("#plus").innerHTML = icon(Plus);
$("#minus").innerHTML = icon(Minus);
$("#locate").innerHTML = icon(LocateFixed);
$("#about").innerHTML = icon(Info);
$("#glass").innerHTML = icon(Search);
$("#plus").onclick = () => zoom(1.4);
$("#minus").onclick = () => zoom(1 / 1.4);
$("#locate").onclick = () => {
  const fail = () => {
    deselect();
    card(
      "Location unavailable",
      "Allow location access, or search for your city.",
      [],
    );
  };
  stopTour();
  dismiss();
  if (view.preset === "Moon") choose(0);
  if (!navigator.geolocation) return fail();
  navigator.geolocation.getCurrentPosition(
    ({ coords: c }) => {
      go(c.latitude, c.longitude, 5, 2.2);
      deselect();
      showPlace(c.latitude, c.longitude, "Your location");
    },
    fail,
    { timeout: 8000 },
  );
};
const canvas = $("#space"),
  pointers = new Map();
let origin,
  dragged = false;
const separation = () => {
  const [a, b] = pointers.values();
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
};
canvas.onwheel = (e) => {
  e.preventDefault();
  const factor = Math.exp(
    -Math.max(-350, Math.min(350, e.deltaY * (e.deltaMode === 1 ? 30 : 1))) *
      0.0021,
  );
  if (!following && factor > 1) {
    const at = unproject(e.clientX, e.clientY);
    const gain = 1 - 1 / factor;
    if (at)
      go(
        view.goalLat + (at[0] - view.lat) * gain,
        view.goalLon + wrap(at[1] - view.lon) * gain,
      );
  }
  zoom(factor);
};
canvas.onpointerdown = (e) => {
  stopTour();
  dismiss();
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, e);
  origin = e;
  dragged = pointers.size > 1;
  document.activeElement?.blur();
};
canvas.onpointermove = (e) => {
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  if (pointers.size === 2) {
    const before = separation();
    pointers.set(e.pointerId, e);
    if (before > 0) zoom(separation() / before);
    return;
  }
  // A finger always slides a little during a tap.
  if (
    Math.hypot(e.clientX - origin.clientX, e.clientY - origin.clientY) >
    (e.pointerType === "touch" ? 12 : 4)
  )
    dragged = true;
  if (dragged) {
    following = null;
    const f = Math.min(
      190 / Math.min(innerHeight, innerWidth),
      (37.2 * (camera.position.length() - 1)) / innerHeight,
    );
    go(
      view.goalLat + (e.clientY - prev.clientY) * f,
      view.goalLon -
        ((e.clientX - prev.clientX) * f) /
          Math.max(0.25, Math.cos((view.lat * Math.PI) / 180)),
      0,
      16,
    );
  }
  pointers.set(e.pointerId, e);
};
canvas.onpointerup = (e) => {
  pointers.delete(e.pointerId);
  if (dragged) return;
  const jump = shortcut(origin.clientX, origin.clientY);
  if (jump) return choose(gallery.findIndex((row) => row[0] === jump));
  // Where the finger landed is more precise than where it lifted.
  const x = origin.clientX,
    y = origin.clientY,
    hit = L.pick(x, y, e.pointerType === "touch" ? 30 : 14);
  if (hit) {
    // Fly to moving things and stay with them.
    const moving = L.layers[hit.k].every && hit.k !== "clouds";
    if (moving)
      go(
        ...geo(where(hit.item)),
        Math.max(view.goalZoom, hit.k === "satellites" ? 1.5 : 5),
        2.6,
      );
    return select(hit.k, hit.item, moving);
  }
  deselect();
  const at = unproject(x, y);
  if (at) {
    go(...at, Math.min(view.preset === "Moon" ? 5 : 30, view.zoom * 1.6));
    if (view.preset !== "Moon") showPlace(...at);
  }
};
canvas.onpointercancel = (e) => pointers.delete(e.pointerId);
document.onkeydown = (e) => {
  if (e.key === "Escape") {
    dismiss();
    stopTour();
    if (document.body.classList.contains("immersive")) hide();
    $("#results").innerHTML = "";
    return deselect();
  }
  if (e.target.matches("input[type=search]") || e.metaKey || e.ctrlKey) return;
  const step = 12 / view.zoom;
  const act = {
    h: hide,
    f: () => $("#full").click(),
    "/": () => $("#query").focus(),
    "+": () => zoom(1.25),
    "=": () => zoom(1.25),
    "-": () => zoom(0.8),
    ArrowLeft: () => go(view.goalLat, view.goalLon - step),
    ArrowRight: () => go(view.goalLat, view.goalLon + step),
    ArrowUp: () => go(view.goalLat + step, view.goalLon),
    ArrowDown: () => go(view.goalLat - step, view.goalLon),
  }[e.key];
  if (act) {
    e.preventDefault();
    act();
  }
};

// Layout
function layout() {
  hero.resize($("#hero").clientWidth || 288, $("#hero").clientHeight || 130);
  sizeDock();
  inset.top = innerWidth <= 680 ? 126 : 88;
  inset.bottom =
    innerWidth <= 680 ? 196 : Math.min(145, Math.max(119, innerHeight * 0.14));
  if (innerHeight < 550) {
    inset.top = 60;
    inset.bottom = 85;
  }
  // The dock is taller than the scenes, so the globe makes room for it.
  if (!$("#dock").hidden)
    inset.bottom = innerWidth <= 680 ? 234 : $("#dock").offsetHeight + 34;
  resize();
}
addEventListener("resize", layout);
document.fonts?.ready.then(layout);
layout();

let last = performance.now(),
  slow = 0,
  drawn = 0;
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.4);
  last = now;
  if (auto) {
    if (now - tourAt > 12500) {
      choose(sceneIndex + 1, true);
      tourAt = now;
    }
    view.goalLon += dt * 1.2;
  }
  if (view.preset === "Earth" && !auto) {
    const zoomed = view.goalZoom > 1.75;
    if (zoomed !== closeRange) {
      closeRange = zoomed;
      setLayers(
        zoomed ? ["city", "planes", "ships", "ports", "rail"] : ["city"],
      );
      status();
    }
  }
  view.tracked = selected?.item;
  L.update(dt);
  if (following && selected) go(...geo(where(selected.item)), 0, view.pace);
  else if (
    !auto &&
    !still.matches &&
    !selected &&
    view.goalZoom < 1.6 &&
    !pointers.size &&
    now - moved > 5000
  )
    view.goalLon += dt * 0.38;
  render(dt);
  drawLabels();
  drawPlaces();
  drawPop(now, dt);
  const at =
    selected && selected.k !== "place" && project(where(selected.item));
  $("#ring").hidden = !at;
  if (at) $("#ring").style.transform = `translate(${at[0]}px,${at[1]}px)`;
  if (now - drawn > 32) {
    const step = Math.min((now - drawn) / 1000, 0.1);
    drawn = now;
    if (!$("#dock").hidden) stage.render(step, still.matches);
    if (hero.kind && !$("#card").hidden) hero.render(step, still.matches);
  }
  if (now > slow) {
    slow = now + 1000;
    if (!$("#track").hidden && !$("#tracks span")) trackList();
    write($("#live"), "UTC");
    write($("#clock"), new Date().toISOString().slice(11, 19));
    write($("#coords"), place(view.lat, wrap(view.lon)));
    write(
      $("#alt"),
      n(
        (camera.position.length() - 1) * (view.preset === "Moon" ? 1737 : 6371),
        "km",
      ),
    );
    status();
    refreshCard();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
