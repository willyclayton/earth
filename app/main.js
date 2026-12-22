import {
  categories,
  feeds,
  refresh,
  layers,
  findTarget,
  pick,
  ianStart,
  ianEnd,
} from "./layers";
import { strata } from "./world";
import "./style.css";
import { view, render, wrap, geo, U, camera } from "./world";
import {
  createElement,
  Search,
  Settings2,
  Maximize,
  Plus,
  Minus,
  LocateFixed,
  X,
  Scan,
  Mountain,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Orbit,
  EyeOff,
  Rewind,
  FastForward,
  CalendarDays,
  Eye,
  Layers,
  Activity,
  Plane,
  Globe2,
  Shell,
  FlaskConical,
  Pause,
  Play,
  Wind,
  Waves,
  Satellite,
  Sun,
  Sprout,
  Moon,
  Network,
  Box,
  Cloud,
  Navigation,
  RotateCcw,
  Clock,
  MapPin,
  Focus,
  Sunrise,
} from "lucide";
const icons = {
  Search,
  Settings2,
  Maximize,
  Plus,
  Minus,
  LocateFixed,
  X,
  Scan,
  Mountain,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Orbit,
  EyeOff,
  Rewind,
  FastForward,
  CalendarDays,
  Eye,
  Layers,
  Activity,
  Plane,
  Globe2,
  Shell,
  FlaskConical,
  Pause,
  Play,
  Wind,
  Waves,
  Satellite,
  Sun,
  Sprout,
  Moon,
  Network,
  Box,
  Cloud,
  Navigation,
  RotateCcw,
  Clock,
  MapPin,
  Focus,
  Sunrise,
};
const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const icon = (k) => createElement(icons[k]).outerHTML;
const modes = [
  ["Natural", "Globe2", "Atmosphere|Clouds|City lights|Aurora|Moon"],
  [
    "Civilization",
    "Network",
    "Atmosphere|City lights|Commercial flights|Maritime shipping",
  ],
  [
    "Atmosphere",
    "Wind",
    "Atmosphere|Clouds|Wind|Pressure|Lightning|Hurricanes",
  ],
  ["Ocean", "Waves", "Atmosphere|Ocean depth|Ocean currents"],
  ["Orbital", "Satellite", "Atmosphere|Clouds|City lights|Satellites|ISS|Moon"],
  ["Infrared", "Sun", "Atmosphere|Temperature"],
  ["Hologram", "Box", "Time zones"],
  ["Geological", "Mountain", "Earthquakes|Volcanoes"],
  [
    "Living Planet",
    "Sprout",
    "Atmosphere|Clouds|Vegetation|Snow coverage|Precipitation|Wildlife migration",
  ],
  ["Midnight", "Moon", "Atmosphere|City lights|Commercial flights|Aurora"],
];
const s = {
  time: Date.now(),
  start: Date.now(),
  elapsed: 0,
  live: true,
  speed: 1,
  paused: false,
  mode: 0,
  layers: new Set(modes[0][2].split("|")),
  solar: false,
  stars: true,
  spin: true,
  detail: true,
  cloud: 0.87,
  auto: false,
  cut: 0,
  experiment: "None",
};
const panels = [
  "Data layers",
  "Earth’s pulse",
  "Follow",
  "X-ray Earth",
  "What if?",
];
$(".rail").innerHTML = panels
  .map(
    (name, i) =>
      (i === 3 ? "<i></i>" : "") +
      '<button aria-label="' +
      name +
      '" data-panel="' +
      name +
      '" data-icon="' +
      ["Layers", "Activity", "Focus", "Shell", "FlaskConical"][i] +
      '"></button>',
  )
  .join("");
$$("[data-icon]").forEach((el) => (el.innerHTML = icon(el.dataset.icon)));
$("#ticks").innerHTML = Array.from(
  { length: 97 },
  (_, i) =>
    '<div style="left:' +
    (i / 96) * 100 +
    '%" class="tick ' +
    (i % 8 === 0 ? "big" : i % 4 === 0 ? "mid" : "") +
    '">' +
    (i % 8 ? "" : "<span></span>") +
    "</div>",
).join("");
const hour = 3600000,
  day = 24 * hour;
let base = Math.floor(s.time / (2 * hour)) * 2 * hour - 12 * hour;
function clock() {
  const d = new Date(s.time),
    iso = d.toISOString();
  $("#date").textContent = d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  $("#clock").textContent = iso.slice(11, 19);
  $("#live").textContent = s.live ? "Live" : s.paused ? "Paused" : "Sim";
  $("#now").classList.toggle("active", s.live);
  $("#pause").innerHTML = icon(s.paused ? "Play" : "Pause");
  $("#pause").title = s.paused ? "Play (Space)" : "Pause (Space)";
  $("#speed").innerHTML = s.speed + "×" + icon("ChevronDown");
  if ($("#mode").textContent !== modes[s.mode][0])
    $("#mode").innerHTML =
      icon(modes[s.mode][1]) + modes[s.mode][0] + icon("ChevronUp");
  if (s.time < base || s.time > base + day)
    base = Math.floor(s.time / (2 * hour)) * 2 * hour - 12 * hour;
  $$(".tick span").forEach(
    (el, i) =>
      (el.textContent = new Date(base + i * 2 * hour)
        .toISOString()
        .slice(11, 16)),
  );
  $("#needle").style.left = ((s.time - base) / day) * 100 + "%";
  $("#scrub").value = (s.time - base) / 1000;
}
function coords() {
  const { lat, lon } = view;
  $("#coords").textContent =
    Math.abs(lat).toFixed(2) +
    "° " +
    (lat < 0 ? "S" : "N") +
    "  " +
    Math.abs(wrap(lon)).toFixed(2) +
    "° " +
    (wrap(lon) < 0 ? "W" : "E");
  $("#alt").textContent =
    Math.round((camera.position.length() - 1) * 6371).toLocaleString("en-US") +
    " km";
}
clock();
let last = performance.now(),
  update = 0;
function frame(now) {
  const delta = (now - last) / 1000,
    dt = Math.min(delta, 0.4);
  last = now;
  if (!s.paused) {
    if (s.live) s.time = Date.now();
    else s.time += delta * 1000 * s.speed;
    s.elapsed += delta * Math.sign(s.speed) * Math.pow(Math.abs(s.speed), 0.43);
    if (s.spin && !s.auto) view.goalLon += dt * 0.38;
  }
  tick(delta);
  render(s, dt);
  if (now > update) {
    clock();
    coords();
    update = now + 400;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

const aside = $("aside"),
  content = $("#content"),
  info = $("#info");
let panel = "",
  target = null,
  replay = null,
  tourTime = 0,
  shot = -1;
const speeds = [-10000, -1000, -100, -10, -1, 1, 10, 100, 1000, 10000];
const experiments = [
  "None",
  "Planetary rings",
  "Double rotation",
  "Sea level +100 m",
  "No axial tilt",
  "Lights out",
  "Drained oceans",
  "Pangaea",
];
const layerSource = {
  Earthquakes: "USGS · M2.5+ · previous day",
  Wildfires: "NASA EONET · open events",
  ISS: "CelesTrak · orbital epoch",
};
const esc = (str) =>
  String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
function button(name, i = "", on = false) {
  return (
    '<button class="' +
    (on ? "on" : "") +
    '">' +
    (i ? icon(i) : "") +
    esc(name) +
    "</button>"
  );
}
function check(name, value) {
  return (
    '<label class="row">' +
    name +
    '<input type="checkbox" ' +
    (value ? "checked" : "") +
    "></label>"
  );
}
function note(title, text) {
  info.hidden = false;
  info.innerHTML =
    "<div>" +
    esc(title) +
    "<small>" +
    esc(text) +
    '</small></div><button title="Dismiss">' +
    icon("X") +
    "</button>";
  $("#info button").onclick = () => {
    stop();
    info.hidden = true;
  };
}
function stop() {
  s.auto = false;
  target = null;
  info.hidden = true;
  $("#auto").classList.remove("on");
}
function close() {
  aside.hidden = true;
  panel = "";
  $$("[data-panel]").forEach((b) => b.classList.remove("on"));
}
function focus(lat, lon, zoom = 1) {
  s.spin = false;
  Object.assign(view, {
    goalLat: Math.max(-89, Math.min(89, lat)),
    goalLon: lon,
    goalZoom: zoom,
  });
}
function mode(i, manual = true) {
  if (manual) {
    stop();
    close();
    if (replay) {
      replay = null;
      s.speed = 1;
    }
  }
  s.mode = (i + 10) % 10;
  s.cut = 0;
  s.experiment = "None";
  s.layers = new Set(modes[s.mode][2].split("|"));
  view.goalZoom = s.mode === 4 ? 0.66 : 1;
  if (manual && [4, 7].includes(s.mode)) updateFeeds();
  clock();
}
function updateFeeds() {
  for (const k of Object.keys(layerSource))
    if (s.layers.has(k) || panel === "Earth’s pulse") refresh(k);
}
function source(k) {
  const f = feeds[k];
  if (!f) return "Loading…";
  return (
    f.source +
    " · " +
    f.date.toISOString().slice(0, 16).replace("T", " ") +
    " UTC"
  );
}
function pulse() {
  content.innerHTML =
    "<h3>Earth observations</h3>" +
    [
      ["Earthquakes · M2.5+", feeds.Earthquakes?.count ?? "…"],
      ["Reported fires", feeds.Wildfires?.count ?? "…"],
      ["Daylight", "50%"],
    ]
      .map(
        ([n, v]) =>
          '<div class="row">' + n + "<output>" + v + "</output></div>",
      )
      .join("") +
    Object.entries(layerSource)
      .map(([k, v]) => "<small>" + v + "<br>" + source(k) + "</small>")
      .join("") +
    "<h3>Global estimates</h3>" +
    [
      ["Aircraft airborne", "~10,000"],
      ["Ships underway", "~50,000"],
      ["Lightning", "~44 / sec"],
      ["Active satellites", "~14,000"],
    ]
      .map(
        ([n, v]) =>
          '<div class="row">' + n + "<output>" + v + "</output></div>",
      )
      .join("") +
    "<small>Rounded reference values, independent of playback. Fire count includes prescribed burns and is capped at 200.</small>";
}
function follow(t) {
  if (!t) return;
  stop();
  close();
  s.cut = 0;
  if (t === "Sunrise") {
    s.solar = true;
    mode(0, false);
    target = t;
    note("Following sunrise", "Solar time · equatorial terminator");
  } else {
    if (
      ["ISS", "Commercial flights", "Maritime shipping", "Hurricanes"].includes(
        t.k,
      ) &&
      s.mode !== 0
    )
      mode(0, false);
    target = t;
    s.layers.add(t.k);
    if (t.k === "ISS") refresh("ISS");
    note(
      t.title,
      t.details +
        (t.k === "ISS"
          ? " · " + source("ISS") + " · approximate outside epoch"
          : ""),
    );
  }
  view.goalZoom = t.k === "ISS" ? 2.25 : 1.5;
  s.spin = false;
}
const settings = {
  "Auto-rotate": "spin",
  "Solar time lighting": "solar",
  "Star field": "stars",
  "8K textures on zoom": "detail",
};
function open(name) {
  if (panel === name) return close();
  close();
  panel = name;
  aside.hidden = false;
  aside.className =
    "glass " +
    (["Search", "Settings", "Time machine"].includes(name)
      ? "right"
      : name === "Cinematic modes"
        ? "bottom"
        : name === "Playback speed"
          ? "speed"
          : "");
  $("h2").textContent = name;
  $$("[data-panel]").forEach((b) =>
    b.classList.toggle("on", b.dataset.panel === name),
  );
  content.innerHTML = "";
  content.scrollTop = 0;
  let action = () => {};
  aside.classList.toggle("xray", name === panels[3]);
  if (name === panels[0]) {
    content.innerHTML =
      "<small>Illustrative layers except dated feeds, lunar position and eclipse geometry. Feeds show the latest available window.</small>" +
      Object.entries(categories)
        .map(
          ([category, list]) =>
            "<h3>" +
            category +
            "</h3>" +
            list
              .split("|")
              .map(
                (k) =>
                  check(k, s.layers.has(k)) +
                  (layerSource[k]
                    ? "<small>" +
                      layerSource[k] +
                      '<br><span id="feed' +
                      k +
                      '">' +
                      source(k) +
                      "</span></small>"
                    : ""),
              )
              .join(""),
        )
        .join("");
    $$("#content input").forEach(
      (input) =>
        (input.onchange = () => {
          stop();
          s.cut = 0;
          const k = input.parentNode.textContent;
          if (input.checked) {
            s.layers.add(k);
            if (layerSource[k]) refresh(k);
          } else s.layers.delete(k);
        }),
    );
  } else if (name === panels[1]) {
    updateFeeds();
    pulse();
  } else if (name === panels[2]) {
    const items = [
      "International Space Station",
      "Chicago → Tokyo",
      "Panama Canal transit",
      "Hurricane Ian",
      "Sunrise",
    ];
    content.innerHTML =
      items
        .map((n, i) =>
          button(n, ["Satellite", "Plane", "Waves", "Wind", "Sunrise"][i]),
        )
        .join("") +
      "<small>Select an object here or click a marker on an active layer. Drag the globe to release. Routes are illustrative.</small>";
    action = (i) => follow(i === 4 ? "Sunrise" : findTarget(items[i]));
  } else if (name === panels[3]) {
    stop();
    if (s.cut === 0) {
      mode(0, false);
      focus(19, 45, innerWidth <= 680 ? 0.73 : 0.94);
    }
    content.innerHTML =
      '<small>Peel back the planet. Drag the globe to rotate the exposed section.</small><output id="depth">' +
      strata[s.cut] +
      '</output><input type="range" aria-label="Depth" min="0" max="6" value="' +
      s.cut +
      '">' +
      strata.map((n, i) => button(n, "", i === s.cut)).join("");
    action = (i) => {
      s.cut = i;
      $("#content input").value = i;
      $("#depth").textContent = strata[i];
      $$("#content button").forEach((b, j) =>
        b.classList.toggle("on", j === i),
      );
    };
    $("#content input").oninput = (e) => action(+e.target.value);
  } else if (name === panels[4]) {
    content.innerHTML =
      "<small>Visual experiments using simplified terrain and orbital assumptions. Flood extent is illustrative.</small>" +
      experiments.map((n) => button(n, "", n === s.experiment)).join("");
    action = (i) => {
      mode(0);
      s.experiment = experiments[i];
      if (i === 1) focus(23, view.lon, 0.53);
      if (i === 2) {
        s.solar = true;
        play(1000);
      }
      if (i === 4) s.solar = true;
      if (i === 5) focus(32, geo(U.sun.value)[1] + 175, 1);
      if (i === 6) s.layers.delete("Clouds");
      if (i === 7) {
        focus(16, 15, 1);
        s.layers.delete("City lights");
        s.layers.delete("Clouds");
        return note(
          "Pangaea",
          "Concept sketch · illustrative coastline with modern relief",
        );
      }
      if (i)
        note(experiments[i], "Illustration · choose Natural to reset the view");
    };
  } else if (name === "Cinematic modes") {
    content.innerHTML = modes
      .map(([n, k], i) => button(n, k, i === s.mode))
      .join("");
    action = (i) => mode(i);
  } else if (name === "Playback speed") {
    content.innerHTML = speeds
      .map((n) =>
        button(n + "×", n < 0 ? "Rewind" : "FastForward", s.speed === n),
      )
      .join("");
    action = (i) => {
      play(speeds[i]);
      close();
    };
  } else if (name === "Settings") {
    content.innerHTML =
      Object.entries(settings)
        .map(([k, v]) => check(k, s[v]))
        .join("") +
      '<small>Opening light is cinematic. Solar time aligns daylight with the UTC clock.</small><h3>Cloud opacity</h3><input type="range" aria-label="Cloud opacity" min="0" max="1.25" step=".01" value="' +
      s.cloud +
      '">' +
      button("Reset view", "RotateCcw") +
      button("Hide interface", "EyeOff") +
      "<small>Drag to rotate · scroll to zoom<br>Space to pause · H for interface · F for fullscreen</small><small>Earth, Moon & stars · Solar System Scope, CC BY 4.0 (adapted)<br>Relief · Natural Earth · Cities · GeoNames, CC BY 4.0</small>";
    $$("#content input[type=checkbox]").forEach(
      (el) =>
        (el.onchange = () => {
          s[settings[el.parentNode.textContent]] = el.checked;
        }),
    );
    $("#content input[type=range]").oninput = (e) =>
      (s.cloud = +e.target.value);
    action = (i) => (i ? hide() : reset());
  } else if (name === "Search") {
    content.innerHTML =
      '<input type="text" id="query" placeholder="City or latitude, longitude" aria-label="Location"><div id="results"></div>';
    const input = $("#query");
    input.focus();
    input.oninput = search;
    input.onkeydown = (e) => {
      if (e.key === "Enter") $("#results button")?.click();
    };
    search();
  } else if (name === "Time machine") {
    content.innerHTML =
      '<h3>Jump to UTC</h3><input type="datetime-local" min="1900-01-01T00:00" max="2100-12-31T23:59" value="' +
      new Date(s.time).toISOString().slice(0, 16) +
      '">' +
      button("Apply date & time", "CalendarDays") +
      button("Replay last 24 hours", "RotateCcw") +
      button("A year in 60 seconds", "Sprout") +
      "<h3>Historical events</h3>" +
      button("Hurricane Ian · 2022", "Wind") +
      button("Total solar eclipse · 2024", "Sun") +
      button("Return to live time", "Clock") +
      "<small>Replays use computed sunlight and simulated layers. Event tracks are approximate. Live feeds have limited history.</small>";
    action = (i) => {
      const input = $("#content input");
      if (!i && (!input.value || !input.reportValidity())) return;
      stop();
      close();
      s.solar = true;
      if (i === 0) jump(Date.parse(input.value + "Z"));
      if (i === 1) run(Date.now() - day, Date.now(), 40);
      if (i === 2) {
        mode(8);
        run(
          Date.UTC(new Date(s.time).getUTCFullYear(), 0, 1),
          Date.UTC(new Date(s.time).getUTCFullYear() + 1, 0, 1),
          60,
        );
      }
      if (i === 3) {
        mode(0);
        run(ianStart, ianEnd, 30);
        follow(findTarget("Hurricane Ian"));
      }
      if (i === 4) {
        mode(0);
        s.layers.add("Solar eclipses");
        focus(29, -102, 1.4);
        run(
          Date.parse("2024-04-08T17:00Z"),
          Date.parse("2024-04-08T20:00Z"),
          45,
        );
      }
      if (i === 5) live();
    };
  }
  if (name !== "Search")
    $$("#content button").forEach((b, i) => (b.onclick = () => action(i)));
}
let cities;
const fold = (str) =>
  str
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
async function search() {
  const input = $("#query");
  cities ??= fetch(import.meta.env.BASE_URL + "cities.json").then((r) => r.json());
  const list = await cities;
  if (!input.isConnected) return;
  const q = fold(input.value.trim());
  let results = [
    ["New York City", "US", 40.71, -74],
    ["Tokyo", "JP", 35.68, 139.69],
    ["London", "GB", 51.5, -0.12],
    ["Sydney", "AU", -33.87, 151.2],
    ["Cairo", "EG", 30, 31.2],
    ["Rio de Janeiro", "BR", -22.9, -43.2],
  ];
  if (q) {
    const pair = q.split(",").map(Number);
    if (
      pair.length === 2 &&
      Math.abs(pair[0]) <= 90 &&
      Math.abs(pair[1]) <= 180
    )
      results = [[q, "", ...pair]];
    else {
      const seen = new Set();
      results = [...results, ...list]
        .filter(([city, country]) => {
          if (seen.has(city + country) || !fold(city).startsWith(q))
            return false;
          seen.add(city + country);
          return true;
        })
        .sort((a, b) => a[0].length - b[0].length)
        .slice(0, 12);
    }
  }
  $("#results").innerHTML =
    results
      .map(([city, country]) => button(city + "  " + country, "MapPin"))
      .join("") || "<small>No matching location</small>";
  $$("#results button").forEach(
    (b, i) =>
      (b.onclick = () => {
        const [city, country, lat, lon] = results[i];
        stop();
        close();
        s.cut = 0;
        focus(lat, lon, 2.6);
        note(
          city + " " + country,
          lat.toFixed(3) + "°, " + lon.toFixed(3) + "° · centered",
        );
      }),
  );
}
function play(speed) {
  replay = null;
  s.speed = speed;
  s.live = false;
  s.paused = false;
  clock();
}
function jump(time) {
  play(1);
  s.time = time;
  s.paused = true;
  s.solar = true;
  clock();
}
function live() {
  play(1);
  s.time = Date.now();
  s.live = true;
  clock();
}
function run(start, end, seconds) {
  s.time = start;
  play(Math.round((end - start) / 1000 / seconds));
  replay = { start, end, seconds };
  clock();
}
function pause() {
  s.paused = !s.paused;
  s.live = false;
  clock();
}
function reset() {
  replay = null;
  mode(0);
  focus(21, 28);
  s.spin = true;
  s.stars = true;
  s.solar = false;
  s.cloud = 0.87;
  s.detail = true;
  live();
}
function hide() {
  close();
  $("main").hidden = !$("main").hidden;
  $("#show").hidden = !$("main").hidden;
}
const shots = [
  [
    0,
    29,
    18,
    1.07,
    "The Blue Marble",
    "Clouds trace the moving edge of sunlight over the Sahara.",
  ],
  [
    1,
    36,
    42,
    1.34,
    "Connected world",
    "Simulated flights link the cities of Europe and Asia.",
  ],
  [
    3,
    32,
    -49,
    1.38,
    "North Atlantic",
    "The Gulf Stream carries warm water northeast from Florida.",
  ],
  [
    4,
    11,
    -125,
    0.64,
    "Low Earth orbit",
    "Illustrative orbital paths surround Earth. The ISS uses SGP4.",
  ],
  [
    8,
    -7,
    -58,
    1.28,
    "Amazon basin",
    "Seasonal vegetation and precipitation shape this vast watershed.",
  ],
  [
    7,
    5,
    128,
    1.14,
    "Pacific Ring of Fire",
    "Earthquake epicenters and volcanic regions trace plate boundaries.",
  ],
  [
    5,
    10,
    34,
    1.18,
    "Heat across latitudes",
    "An illustrative temperature gradient from equator to pole.",
  ],
  [
    9,
    51,
    6,
    1.6,
    "After dark",
    "Night lights reveal the dense urban corridors of western Europe.",
  ],
];
function tick(delta) {
  if (replay && s.time >= replay.end) {
    s.time = replay.end;
    replay = null;
    s.paused = true;
    s.speed = 1;
  }
  if (s.time > Date.UTC(2200, 0) || s.time < Date.UTC(1800, 0)) live();
  if (s.auto) {
    if (!s.paused) tourTime += Math.min(delta, 1);
    const index = Math.floor(tourTime / 15) % shots.length;
    const [m, lat, lon, z, title, description] = shots[index];
    if (index !== shot) {
      mode(m, false);
      shot = index;
      note(title, description);
    }
    focus(
      lat + 4 * Math.sin(tourTime * 0.15),
      lon + ((tourTime % 15) - 7) * 1.45,
      z + 0.09 * Math.sin(tourTime * 0.29),
    );
  }
  layers(s);
  if (target) {
    if (target === "Sunrise") focus(0, geo(U.sun.value)[1] - 90, view.goalZoom);
    else if (target.o.position.length())
      focus(...geo(target.o.position), view.goalZoom);
  }
}
$$("[data-panel]").forEach((b) => (b.onclick = () => open(b.dataset.panel)));
$("#close").onclick = close;
$("#prev").onclick = () => mode(s.mode - 1);
$("#next").onclick = () => mode(s.mode + 1);
$("#live").onclick = $("#now").onclick = () => {
  close();
  live();
};
$("#pause").onclick = pause;
$("#back").onclick = () =>
  play(s.speed >= 0 ? -1 : Math.max(-10000, s.speed * 10));
$("#forward").onclick = () =>
  play(s.speed < 0 ? 1 : Math.min(10000, s.speed * 10));
$("#scrub").oninput = (e) => jump(base + e.target.value * 1000);
$("#hide").onclick = $("#show").onclick = hide;
$("#north").onclick = reset;
$("#full").onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    note("Fullscreen unavailable", "Use your browser’s fullscreen command.");
  }
};
$("#auto").onclick = () => {
  close();
  if (s.auto) {
    stop();
    return;
  }
  stop();
  shot = -1;
  tourTime = 0;
  s.auto = true;
  s.paused = false;
  $("#auto").classList.add("on");
};
$("#locate").onclick = () => {
  const fail = () =>
    note("Location unavailable", "Allow location access or search for a city.");
  if (!navigator.geolocation) return fail();
  navigator.geolocation.getCurrentPosition(
    ({ coords: c }) => {
      stop();
      close();
      focus(c.latitude, c.longitude, 3);
    },
    fail,
    { timeout: 8000 },
  );
};
function zoom(factor) {
  view.goalZoom = Math.max(0.41, Math.min(12, view.goalZoom * factor));
}
$("#plus").onclick = () => zoom(1.3);
$("#minus").onclick = () => zoom(1 / 1.3);
const canvas = $("#space"),
  pointers = new Map();
let origin,
  dragged = false;
function separation() {
  const [a, b] = pointers.values();
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}
canvas.onwheel = (e) => {
  e.preventDefault();
  if (s.auto) stop();
  zoom(Math.exp(-e.deltaY * 0.0014));
};
canvas.onpointerdown = (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, e);
  origin = e;
  dragged = pointers.size > 1;
  if (panel && panel !== panels[3]) close();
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
  if (Math.hypot(e.clientX - origin.clientX, e.clientY - origin.clientY) > 3)
    dragged = true;
  if (dragged) {
    stop();
    const f = 138 / (Math.min(innerWidth, innerHeight) * view.zoom);
    focus(
      view.goalLat + (e.clientY - prev.clientY) * f,
      view.goalLon - (e.clientX - prev.clientX) * f,
      view.goalZoom,
    );
  }
  pointers.set(e.pointerId, e);
};
canvas.onpointerup = (e) => {
  pointers.delete(e.pointerId);
  if (!dragged) follow(pick(e.clientX, e.clientY));
};
canvas.onpointercancel = (e) => pointers.delete(e.pointerId);
document.onkeydown = (e) => {
  if (e.key === "Escape") {
    if ($("main").hidden) hide();
    else if (panel) close();
    else stop();
    return;
  }
  if (e.target.tagName === "INPUT" && e.target.id !== "scrub") return;
  const fn = {
    " ": pause,
    h: hide,
    f: $("#full").onclick,
    "/": () => open("Search"),
    "+": () => zoom(1.25),
    "-": () => zoom(0.8),
    ArrowRight: $("#next").onclick,
    ArrowLeft: $("#prev").onclick,
  }[e.key];
  if (fn) {
    e.preventDefault();
    fn();
  }
};
setInterval(() => {
  if (panel === panels[1]) pulse();
  if (panel === panels[0])
    for (const k of Object.keys(layerSource))
      $("#feed" + k).textContent = source(k);
}, 1200);
setInterval(updateFeeds, 300000);
