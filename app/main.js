import "./style.css";
import {
  createElement,
  Plus,
  Minus,
  LocateFixed,
  X,
  Search,
  Info,
} from "lucide";
import {
  view,
  render,
  resize,
  inset,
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

// The dock: one live 3D scene per layer
const still = matchMedia("(prefers-reduced-motion: reduce)");
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem("layers"));
  } catch {
    return null;
  }
})() || [
  "planes",
  "ships",
  "trains",
  "satellites",
  "clouds",
  "city",
  "daynight",
];
// Layers sit in three groups. Opening one shows its layers above the group names.
const groups = {
  Traffic: ["planes", "ships", "trains", "satellites"],
  Weather: ["clouds", "precipitation", "wind", "temperature"],
  Map: ["daynight", "city", "airports", "ports", "rail"],
};
$("#groups").innerHTML = Object.keys(groups)
  .map(
    (g) =>
      `<button class="group" data-group="${g}" aria-expanded="false" aria-controls="tray-${g}"><span class="art"></span><b>${g}</b><small></small></button>`,
  )
  .join("");
$("#dock").insertAdjacentHTML(
  "beforeend",
  Object.entries(groups)
    .map(
      ([g, keys]) =>
        `<div class="tray" id="tray-${g}" role="group" aria-label="${g} layers" hidden>` +
        keys
          .map((k) => {
            const l = L.layers[k];
            return `<button class="tile" data-layer="${k}" style="--c:${l.color}" aria-label="${l.name}" aria-pressed="${saved.includes(k)}"><span class="art"></span><b>${l.short || l.name}</b><small></small></button>`;
          })
          .join("") +
        "</div>",
    )
    .join(""),
);
const tiles = [...document.querySelectorAll(".tile")],
  stage = new Stage($("#stage"));
// Hidden art has no width, so its scene is not drawn.
const artOf = (el) => {
  const art = el.querySelector(".art");
  return () =>
    art.offsetWidth && art.offsetHeight
      ? {
          x: art.offsetLeft,
          y: art.offsetTop,
          w: art.offsetWidth,
          h: art.offsetHeight,
        }
      : null;
};
const groupButtons = [...document.querySelectorAll(".group")];
let opened = null;
function openGroup(g) {
  opened = g;
  $("#dock").classList.toggle("open", !!g);
  for (const el of groupButtons) {
    const on = el.dataset.group === g;
    el.setAttribute("aria-expanded", on);
    $("#tray-" + el.dataset.group).hidden = !on;
  }
  layout();
}
for (const el of groupButtons) {
  const g = el.dataset.group;
  el.scene = stage.add(groups[g][0], artOf(el));
  el.onclick = () => openGroup(opened === g ? null : g);
  el.onpointerenter = (e) => (el.scene.hover = e.pointerType === "mouse");
  el.onpointerleave = () => (el.scene.hover = false);
}
for (const el of tiles) {
  const k = el.dataset.layer;
  const item = stage.add(k, artOf(el));
  const set = (on) => {
    item.on = on;
    el.setAttribute("aria-pressed", on);
    L.toggle(k, on);
  };
  set(saved.includes(k));
  el.onclick = () => {
    set(!item.on);
    localStorage.setItem("layers", JSON.stringify([...L.enabled]));
    status();
    legend();
    layout();
    if (item.on) pop(k);
    else if (popped === k) pop(null);
  };
  // Only a real mouse or the keyboard previews a layer. On a phone, changing the
  // page as a finger lands makes the browser drop the tap.
  const preview = () => {
    item.hover = true;
    pop(k);
  };
  el.onpointerenter = (e) => e.pointerType === "mouse" && preview();
  el.onfocus = () => el.matches(":focus-visible") && preview();
  el.onpointerleave = el.onblur = () => (item.hover = false);
}
const number = (x) => x.toLocaleString("en-US");
// Text lives in one panel, opened with the info button.
$("#info").innerHTML = Object.entries(L.layers)
  .map(
    ([k, l]) =>
      `<p data-info="${k}"><b style="color:${l.color}">${l.name}</b> <span></span> <a href="${l.source[1]}" target="_blank" rel="noopener">${l.source[0]}</a></p>`,
  )
  .join("");
$("#about").onclick = () => {
  const open = $("#info").hidden;
  if (open) {
    deselect();
    pop(null);
  }
  $("#info").hidden = !open;
  $("#about").setAttribute("aria-expanded", open);
};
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
  // A closed group still says how many layers are on, and if one has failed.
  for (const el of groupButtons) {
    const on = groups[el.dataset.group].filter((k) => L.enabled.has(k)),
      bad = on.filter((k) => L.state[k]?.error);
    el.scene.on = on.length > 0;
    el.classList.toggle("bad", bad.length > 0);
    write(
      el.lastElementChild,
      bad.length
        ? bad.length + " offline"
        : on.length
          ? on.length + " on"
          : "Off",
    );
  }
  for (const a of $("#credit").children)
    a.hidden = !L.enabled.has(a.dataset.for);
}

// A big number rises over the globe for the layer just picked, counting up.
let popped = null,
  popUntil = 0,
  shown = 0;
const waiting = saved.filter((k) =>
  ["planes", "ships", "trains", "satellites"].includes(k),
);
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
  if (!popped) {
    // On arrival, introduce each moving layer once, as its data comes in.
    const next = waiting.findIndex((k) => L.state[k]?.n && L.enabled.has(k));
    if (
      next >= 0 &&
      now > popUntil + 500 &&
      $("#card").hidden &&
      $("#info").hidden
    )
      pop(waiting.splice(next, 1)[0]);
    return;
  }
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
        go(lat, lon, 5, 2.2);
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
      found[i].run();
    };
  });
};
$("#query").onkeydown = (e) => {
  if (e.key === "Enter") $("#results button")?.click();
};

// City labels
const pool = Array.from({ length: 34 }, () => {
  const el = document.createElement("span");
  el.hidden = true;
  $("#labels").append(el);
  return el;
});
function drawLabels() {
  let used = 0;
  if (L.enabled.has("city") && view.zoom > 1.5) {
    const boxes = [],
      floor = 7e6 / view.zoom ** 2;
    for (const c of L.labels) {
      if (used === pool.length || c[3] < floor) break;
      const s = project((c.v ??= vec(c[1], c[2], 1.001)));
      if (!s || s[1] < 74 || s[1] > innerHeight - inset.bottom + 40) continue;
      const w = c[0].length * 6.6 + 12,
        [x, y] = s;
      if (
        boxes.some(
          (b) => Math.abs(b[1] - y) < 20 && x < b[0] + b[2] && b[0] < x + w,
        )
      )
        continue;
      boxes.push([x, y, w]);
      const el = pool[used++];
      el.hidden = false;
      if (el.textContent !== c[0]) el.textContent = c[0];
      el.style.transform = `translate(${x + 5}px,${y - 8}px)`;
    }
  }
  for (; used < pool.length; used++) pool[used].hidden = true;
}

// Camera controls
const zoom = (f) =>
  (view.goalZoom = Math.max(0.45, Math.min(16, view.goalZoom * f)));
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
  zoom(Math.exp(-e.deltaY * 0.0014));
};
canvas.onpointerdown = (e) => {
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
    const f = 116 / (Math.min(innerWidth, innerHeight) * view.zoom);
    go(
      view.goalLat + (e.clientY - prev.clientY) * f,
      view.goalLon - (e.clientX - prev.clientX) * f,
    );
  }
  pointers.set(e.pointerId, e);
};
canvas.onpointerup = (e) => {
  pointers.delete(e.pointerId);
  if (dragged) return;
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
  if (at) showPlace(...at);
};
canvas.onpointercancel = (e) => pointers.delete(e.pointerId);
document.onkeydown = (e) => {
  if (e.key === "Escape") {
    $("#results").innerHTML = "";
    if (!selected && opened) {
      groupButtons.find((el) => el.dataset.group === opened).focus();
      openGroup(null);
    }
    return deselect();
  }
  if (e.target.matches("input[type=search]") || e.metaKey || e.ctrlKey) return;
  const step = 12 / view.zoom;
  const act = {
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
  stage.resize($("#dock").clientWidth, $("#dock").clientHeight);
  hero.resize($("#hero").clientWidth || 288, $("#hero").clientHeight || 130);
  inset.top = innerWidth < 720 ? 40 : 24;
  inset.bottom = $("footer").offsetHeight - 10;
  document.body.style.setProperty(
    "--dock",
    $("footer").offsetHeight - 40 + "px",
  );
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
  L.update(dt);
  if (following && selected) go(...geo(where(selected.item)), 0, view.pace);
  else if (
    !still.matches &&
    !selected &&
    view.goalZoom < 1.6 &&
    !pointers.size &&
    now - moved > 5000
  )
    view.goalLon += dt * 1.1;
  render(dt);
  drawLabels();
  drawPop(now, dt);
  const at =
    selected && selected.k !== "place" && project(where(selected.item));
  $("#ring").hidden = !at;
  if (at) $("#ring").style.transform = `translate(${at[0]}px,${at[1]}px)`;
  if (now - drawn > 32) {
    const step = Math.min((now - drawn) / 1000, 0.1);
    drawn = now;
    stage.render(step, still.matches);
    if (hero.kind && !$("#card").hidden) hero.render(step, still.matches);
  }
  if (now > slow) {
    slow = now + 1000;
    status();
    refreshCard();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
