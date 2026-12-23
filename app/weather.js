// NOAA GFS 0.25° fields for the hour closest to now, read straight from NOAA's public S3 bucket.
const BUCKET = "https://noaa-gfs-bdp-pds.s3.amazonaws.com/";
const HOUR = 3600000;
const FIELDS = {
  temperature: "TMP:2 m above ground",
  skin: "TMP:surface",
  u: "UGRD:10 m above ground",
  v: "VGRD:10 m above ground",
  rain: "PRATE:surface",
  snow: "CSNOW:surface",
  cloud: "TCDC:entire atmosphere",
};
let worker,
  serial = 0;
const waiting = new Map();
function decodeRemote(url, range) {
  if (!worker) {
    worker = new Worker(new URL("./grib.worker.js", import.meta.url), {
      type: "module",
    });
    worker.onmessage = ({ data: { id, field, error } }) => {
      const [resolve, reject] = waiting.get(id);
      waiting.delete(id);
      error ? reject(Error(error)) : resolve(field);
    };
  }
  return new Promise((resolve, reject) => {
    waiting.set(++serial, [resolve, reject]);
    worker.postMessage({ id: serial, url, range });
  });
}
let run, runHour;
export const currentHour = () => Math.round(Date.now() / HOUR) * HOUR;
// Newest model run that already has a forecast for the current hour.
async function findRun(valid) {
  const newest = Math.floor((Date.now() - 3.5 * HOUR) / (6 * HOUR)) * 6 * HOUR;
  for (let i = 0; i < 5; i++) {
    const cycle = newest - i * 6 * HOUR,
      iso = new Date(cycle).toISOString(),
      hh = iso.slice(11, 13),
      f = String((valid - cycle) / HOUR).padStart(3, "0");
    const url =
      BUCKET +
      `gfs.${iso.slice(0, 10).replaceAll("-", "")}/${hh}/atmos/gfs.t${hh}z.pgrb2.0p25.f${f}`;
    const r = await fetch(url + ".idx", { signal: AbortSignal.timeout(20000) });
    if (!r.ok) continue;
    const rows = (await r.text())
      .trim()
      .split("\n")
      .map((l) => l.split(":"));
    return { url, rows, cycle, valid, fields: {} };
  }
  throw Error("No current NOAA run");
}
export async function field(name) {
  const valid = currentHour();
  if (runHour !== valid) {
    runHour = valid;
    run = findRun(valid);
    run.catch(() => (runHour = 0));
  }
  const current = await run;
  current.fields[name] ??= (async () => {
    // "ave" rows are averages over several hours, not the current value.
    const i = current.rows.findIndex(
      (r) => r[3] + ":" + r[4] === FIELDS[name] && /^\d+ hour fcst$/.test(r[5]),
    );
    if (i < 0) throw Error("Field missing from NOAA run");
    return decodeRemote(
      current.url,
      current.rows[i][1] + "-" + (current.rows[i + 1][1] - 1),
    );
  })();
  current.fields[name].catch(() => delete current.fields[name]);
  return {
    ...(await current.fields[name]),
    valid: current.valid,
    cycle: current.cycle,
  };
}
// Bilinear lookup. Rows run north to south, columns east from Greenwich.
export function sample({ nx, ny, values }, lat, lon) {
  const x = ((((lon % 360) + 360) % 360) / 360) * nx,
    y = ((90 - lat) / 180) * (ny - 1);
  const x0 = Math.floor(x) % nx,
    x1 = (x0 + 1) % nx,
    y0 = Math.min(ny - 2, Math.max(0, Math.floor(y))),
    fx = x - Math.floor(x),
    fy = y - y0;
  const a = values[y0 * nx + x0] * (1 - fx) + values[y0 * nx + x1] * fx,
    b = values[(y0 + 1) * nx + x0] * (1 - fx) + values[(y0 + 1) * nx + x1] * fx;
  return a * (1 - fy) + b * fy;
}

// Observed rain over the lower 48 states: NOAA MRMS radar mosaic, every 2 minutes.
export async function radar() {
  const bucket = "https://noaa-mrms-pds.s3.amazonaws.com/",
    stamp = (t) =>
      new Date(t)
        .toISOString()
        .replace(/[-:]/g, "")
        .slice(0, 15)
        .replace("T", "-");
  const from = stamp(Date.now() - 20 * 60000),
    keys = [];
  for (const date of new Set([
    from.slice(0, 8),
    stamp(Date.now()).slice(0, 8),
  ])) {
    const dir = `CONUS/PrecipRate_00.00/${date}/`;
    const r = await fetch(
      `${bucket}?prefix=${dir}&marker=${dir}MRMS_PrecipRate_00.00_${from}`,
      { signal: AbortSignal.timeout(20000) },
    );
    if (!r.ok) throw Error("NOAA radar returned " + r.status);
    keys.push(
      ...[...(await r.text()).matchAll(/<Key>([^<]+)/g)].map((m) => m[1]),
    );
  }
  const key = keys.at(-1);
  if (!key) throw Error("No current radar");
  const [, d, t] = /_(\d{8})-(\d{6})\./.exec(key);
  const w = new Worker(new URL("./radar.worker.js", import.meta.url), {
    type: "module",
  });
  try {
    const result = await new Promise((resolve, reject) => {
      w.onmessage = (e) =>
        e.data.error ? reject(Error(e.data.error)) : resolve(e.data);
      w.onerror = () => reject(Error("Radar decoding failed"));
      w.postMessage(bucket + key);
    });
    result.time = Date.parse(
      `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4)}Z`,
    );
    return result;
  } finally {
    w.terminate();
  }
}
// Rate in mm/h, or null outside radar coverage.
export function radarAt({ nx, ny, north, west, step, values }, lat, lon) {
  const x = Math.floor((lon - west) / step),
    y = Math.floor((north - lat) / step);
  if (x < 0 || y < 0 || x >= nx || y >= ny) return null;
  const v = values[y * nx + x];
  return v < 0 ? null : v;
}

// Newest satellite cloud image. Usually 35 to 95 minutes old.
export async function satelliteClouds(maxTexture) {
  const bucket = "https://noaa-gmgsi-pds.s3.amazonaws.com/";
  for (let back = 0; back < 4; back++) {
    const t = Math.floor(Date.now() / HOUR - back) * HOUR,
      iso = new Date(t).toISOString();
    const r = await fetch(
      `${bucket}?prefix=GMGSI_LW/${iso.slice(0, 13).replace(/[-T]/g, "/")}/`,
      { signal: AbortSignal.timeout(20000) },
    );
    if (!r.ok) throw Error("NOAA satellite mosaic returned " + r.status);
    const key = [...(await r.text()).matchAll(/<Key>([^<]+)/g)].at(-1)?.[1];
    if (!key) continue;
    const w = new Worker(new URL("./clouds.worker.js", import.meta.url), {
      type: "module",
    });
    try {
      const image = await new Promise((resolve, reject) => {
        w.onmessage = (e) =>
          e.data.error ? reject(Error(e.data.error)) : resolve(e.data);
        w.onerror = () => reject(Error("Cloud decoding failed"));
        w.postMessage({ url: bucket + key, stride: maxTexture < 5000 ? 2 : 1 });
      });
      return { ...image, time: t };
    } finally {
      w.terminate();
    }
  }
  throw Error("No recent satellite image");
}
