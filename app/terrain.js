// NASA GIBS, EPSG:4326 500m matrix. Keep a small local atlas around the
// camera and retain the last complete one while its replacement is loading.
import * as T from "three";
const cache = new Map();
let active = "",
  pending = "",
  timer,
  atlas,
  opacity = 0;
function tile(level, row, col) {
  const path = [level, row, col].join("/");
  if (cache.has(path)) return cache.get(path);
  const request = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src =
      "https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/BlueMarble_ShadedRelief_Bathymetry/default/2004-07-01/500m/" +
      path +
      ".jpeg";
  });
  cache.set(path, request);
  if (cache.size > 40) cache.delete(cache.keys().next().value);
  return request;
}
export const detailUniforms = {
  localMap: { value: null },
  localRect: { value: new T.Vector3() },
  detail: { value: 0 },
};
async function build(level, x, y, key) {
  const nx = 360 / (288 / 2 ** level);
  const images = await Promise.all(
    Array.from({ length: 9 }, (_, i) =>
      tile(level, y + Math.floor(i / 3), (x + (i % 3) + nx) % nx),
    ),
  );
  if (key !== pending) return;
  active = key;
  if (images.some((i) => !i)) return;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1536;
  const context = canvas.getContext("2d");
  images.forEach((img, i) =>
    context.drawImage(img, (i % 3) * 512, Math.floor(i / 3) * 512),
  );
  atlas?.dispose();
  atlas = new T.CanvasTexture(canvas);
  detailUniforms.localMap.value = atlas;
  detailUniforms.localRect.value.set(
    (x + 1.5) / nx,
    1 - ((y + 1.5) * 2) / nx,
    nx / 3,
  );
  opacity = 0;
}
export function terrain(enabled, zoom, lat, lon, dt) {
  let key = "";
  if (enabled && zoom > 4.2) {
    const level = zoom > 15 ? 7 : zoom > 9 ? 6 : 5;
    const nx = 360 / (288 / 2 ** level);
    const x = Math.floor(((lon + 180) / 360) * nx) - 1;
    const y = T.MathUtils.clamp(
      Math.floor(((90 - lat) / 360) * nx) - 1,
      0,
      nx / 2 - 3,
    );
    key = [level, x, y].join("/");
    if (key !== active && key !== pending) {
      clearTimeout(timer);
      timer = setTimeout(() => build(level, x, y, key), 240);
    }
  }
  if (pending !== key && (!key || key === active)) clearTimeout(timer);
  pending = key;
  opacity = Math.min(1, opacity + dt * 2);
  detailUniforms.detail.value =
    atlas && enabled ? opacity * T.MathUtils.smoothstep(zoom, 4.2, 7) : 0;
}
