import { PLANES_RELAY } from "./config";
// Live position feeds. Every item carries the time of its own fix, and anything
// older than the feed's limit is dropped rather than shown as current.
const MINUTE = 60000;
async function get(url, options = {}) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(25000),
    ...options,
  });
  if (!r.ok) throw Error(new URL(url).host + " returned " + r.status);
  return r.json();
}
const fresh = (items, limit) => {
  const now = Date.now();
  return items.filter(
    (i) =>
      Number.isFinite(i.lat) &&
      Number.isFinite(i.lon) &&
      now - i.time < limit &&
      i.time - now < 5 * MINUTE,
  );
};

// adsb.fi serves 250 nautical mile circles at one request per second, so this
// covers seven circles around the middle of the map, nearest first.
const aircraft = new Map();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function planes({ lat, lon }, show, moved) {
  if (!PLANES_RELAY) throw Error("the aircraft relay is not set up yet");
  const spots = [[lat, lon]];
  for (let a = 0; a < 360; a += 60) {
    const y = lat + 7 * Math.cos((a * Math.PI) / 180);
    if (Math.abs(y) < 88)
      spots.push([
        y,
        lon +
          (7 * Math.sin((a * Math.PI) / 180)) / Math.cos((y * Math.PI) / 180),
      ]);
  }
  let failure,
    answered = 0;
  const current = () => {
    const items = fresh([...aircraft.values()], MINUTE);
    aircraft.clear();
    for (const i of items) aircraft.set(i.id, i);
    return items;
  };
  for (const [y, x] of spots) {
    if (moved()) break;
    try {
      const d = await get(
        new URL(
          `${PLANES_RELAY}/${y.toFixed(2)}/${(((((x + 180) % 360) + 360) % 360) - 180).toFixed(2)}`,
          location.href,
        ),
      );
      const now = Date.now();
      for (const a of d.ac)
        if (a.alt_baro !== "ground" && a.lat != null)
          aircraft.set(a.hex, {
            id: a.hex,
            callsign: (a.flight || "").trim(),
            model: a.desc || a.t,
            registration: a.r,
            time: now - (a.seen_pos || 0) * 1000,
            lat: a.lat,
            lon: a.lon,
            feet: a.alt_baro ?? a.alt_geom,
            speed: (a.gs || 0) * 0.514444,
            heading: a.track ?? a.true_heading ?? 0,
            climb: a.baro_rate ?? a.geom_rate,
          });
      answered++;
      show(current());
    } catch (e) {
      failure = e;
    }
    await wait(1100);
  }
  if (!answered && failure) throw failure;
  return { source: "adsb.fi", items: current() };
}

let registry;
export async function ships() {
  const base = "https://meri.digitraffic.fi/api/ais/v1/";
  registry ??= get(base + "vessels").then(
    (list) => new Map(list.map((v) => [v.mmsi, v])),
  );
  registry.catch(() => (registry = null));
  const [names, d] = await Promise.all([
    registry,
    get(base + "locations?from=" + (Date.now() - 20 * MINUTE)),
  ]);
  const items = d.features.map(({ mmsi, geometry, properties: p }) => {
    const v = names.get(mmsi) || {};
    return {
      id: mmsi,
      name: v.name,
      type: v.shipType,
      destination: v.destination,
      draught: v.draught / 10,
      lon: geometry.coordinates[0],
      lat: geometry.coordinates[1],
      time: p.timestampExternal,
      // AIS: 102.3 kn, 360° and 511 mean "not available".
      knots: p.sog < 102 ? p.sog : null,
      speed: p.sog < 102 ? p.sog * 0.514444 : 0,
      heading: p.cog < 360 ? p.cog : p.heading < 360 ? p.heading : 0,
    };
  });
  return {
    source: "Fintraffic AIS",
    // AIS types 70-79 are cargo ships, 80-89 tankers.
    items: fresh(
      items.filter((i) => i.type >= 70 && i.type < 90),
      20 * MINUTE,
    ),
  };
}

const COMPASS = {
  N: 0,
  NE: 45,
  E: 90,
  SE: 135,
  S: 180,
  SW: 225,
  W: 270,
  NW: 315,
};
async function amtraker() {
  const d = await get("https://api-v3.amtraker.com/v3/trains");
  return Object.values(d)
    .flat()
    .filter((t) => t.trainState === "Active")
    .map((t) => ({
      id: "us" + t.trainID,
      name: t.routeName + " " + t.trainNum,
      operator: t.provider || "Amtrak",
      from: t.origName,
      to: t.destName,
      lat: t.lat,
      lon: t.lon,
      heading: COMPASS[t.heading] ?? 0,
      kmh: t.velocity * 1.609344,
      time: Date.parse(t.lastValTS),
    }));
}
async function finland() {
  const d = await get(
    "https://rata.digitraffic.fi/api/v1/train-locations/latest/",
  );
  return d.map((t) => ({
    id: "fi" + t.trainNumber,
    name: "Train " + t.trainNumber,
    operator: "Finland",
    lat: t.location.coordinates[1],
    lon: t.location.coordinates[0],
    kmh: t.speed,
    time: Date.parse(t.timestamp),
  }));
}
export async function trains() {
  const parts = await Promise.allSettled([amtraker(), finland()]);
  const good = parts.filter((p) => p.status === "fulfilled");
  if (!good.length) throw parts[0].reason;
  return {
    source: ["Amtraker", "Fintraffic"]
      .filter((_, i) => parts[i].status === "fulfilled")
      .join(" + "),
    partial: good.length < 2,
    items: fresh(
      good.flatMap((p) => p.value),
      20 * MINUTE,
    ),
  };
}

// CelesTrak asks clients to reuse each file for two hours.
const GROUPS = {
  stations: "Space station",
  visual: "Bright satellite or rocket stage",
  weather: "Weather satellite",
};
// It also refuses repeat downloads, so each group keeps its own copy. Elements
// stay accurate to a few kilometres for a day or two.
export async function orbits() {
  const store = JSON.parse(localStorage.getItem("orbits") || "{}"),
    seen = new Map();
  let failure;
  for (const [group, kind] of Object.entries(GROUPS)) {
    if (!(Date.now() - store[group]?.at < 120 * MINUTE))
      try {
        store[group] = {
          list: await get(
            `https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=json`,
          ),
          at: Date.now(),
        };
      } catch (e) {
        failure = e;
      }
    for (const o of store[group]?.list || [])
      if (
        !seen.has(o.NORAD_CAT_ID) &&
        Date.now() - Date.parse(o.EPOCH + "Z") < 3 * 24 * 60 * MINUTE
      )
        seen.set(o.NORAD_CAT_ID, { ...o, kind });
  }
  try {
    localStorage.setItem("orbits", JSON.stringify(store));
  } catch {
    // Storage full or blocked: fetch again next time.
  }
  if (!seen.size) throw failure || Error("No current orbits");
  return { list: [...seen.values()] };
}

export async function storms() {
  const d = await get(
    "https://eonet.gsfc.nasa.gov/api/v3/events?category=severeStorms&status=open",
  );
  return d.events
    .map((e) => {
      const track = e.geometry.filter((g) => g.type === "Point"),
        last = track.at(-1);
      return (
        last && {
          name: e.title,
          lat: last.coordinates[1],
          lon: last.coordinates[0],
          time: Date.parse(last.date),
          wind: last.magnitudeValue,
          unit: last.magnitudeUnit,
          track: track.flatMap((g) => g.coordinates.slice(0, 2)),
        }
      );
    })
    .filter((s) => s && Date.now() - s.time < 36 * 60 * MINUTE);
}

// Usual airports for a callsign, from the community-kept VRS standing data.
const routes = new Map();
export async function route(callsign) {
  const code = /^[A-Z]{3}(?=\d)/.exec(callsign)?.[0];
  if (!code) return null;
  if (!routes.has(code))
    routes.set(
      code,
      fetch(
        `https://raw.githubusercontent.com/vradarserver/standing-data/main/routes/schema-01/${code[0]}/${code}-all.csv`,
      ).then(async (r) =>
        r.ok
          ? new Map(
              (await r.text())
                .split(/\r?\n/)
                .map((l) => l.split(","))
                .map((c) => [c[0], c[4]?.split("-")]),
            )
          : new Map(),
      ),
    );
  try {
    return (await routes.get(code)).get(callsign) || null;
  } catch {
    routes.delete(code);
    return null;
  }
}
