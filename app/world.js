import * as T from "three";
import {
  GeoVector,
  Rotation_EQJ_EQD,
  RotateVector,
  SiderealTime,
} from "astronomy-engine";
import frag from "./surface.glsl?raw";
export const D = Math.PI / 180,
  V = T.Vector3,
  BASE = import.meta.env.BASE_URL;
export const vec = (lat, lon, r = 1) =>
  new V(
    Math.sin(lon * D) * Math.cos(lat * D),
    Math.sin(lat * D),
    Math.cos(lon * D) * Math.cos(lat * D),
  ).multiplyScalar(r);
export const geo = (v) => [
  Math.asin(T.MathUtils.clamp(v.y / v.length(), -1, 1)) / D,
  Math.atan2(v.x, v.z) / D,
];
export const wrap = (x) => T.MathUtils.euclideanModulo(x + 180, 360) - 180;
export const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(36, 1, 0.01, 120);
const canvas = document.querySelector("canvas");
const fatal = (text) =>
  (document.querySelector("#loading small").textContent = text);
if (!canvas.getContext("webgl2", { alpha: true, antialias: true })) {
  fatal("WebGL 2 is unavailable. Turn on hardware acceleration to continue.");
  throw Error("WebGL 2 required");
}
const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
const gl = renderer.getContext(),
  debug = gl.getExtension("WEBGL_debug_renderer_info");
const software =
  debug &&
  /swiftshader|llvmpipe|software/i.test(
    gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
  );
const loader = new T.TextureLoader();
let loaded = 0;
const maps = {
  dayMap: "daymap4.jpg",
  nightMap: "nightmap4.jpg",
  waterMap: "water.png",
  heightMap: "height.jpg",
};
function load(file, done) {
  const map = loader.load(BASE + file, done, undefined, () =>
    fatal("A map texture failed to load. Refresh to retry."),
  );
  map.wrapS = T.RepeatWrapping;
  return map;
}
export const U = { sun: { value: new V() } };
for (const [name, file] of Object.entries(maps))
  U[name] = {
    value: load(file, () => {
      if (++loaded === 4)
        document.querySelector("#loading").classList.add("done");
    }),
  };
const blank = new T.DataTexture(new Uint8Array(4), 1, 1);
blank.needsUpdate = true;
for (const k of ["cloudMap", "tempMap", "rainMap", "radarMap"])
  U[k] = { value: blank };
for (const k of ["daynight", "lights", "clouds", "heat", "rain"])
  U[k] = { value: 0 };
// west, north, width, height in degrees
U.radarBox = { value: new T.Vector4(0, 0, 1, 1) };
// Rows arrive north first; textures start at the south.
export function gridTexture(name, nx, ny, channels, fn) {
  const data = new Uint8Array(nx * ny * channels);
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++)
      for (let c = 0; c < channels; c++)
        data[((ny - 1 - y) * nx + x) * channels + c] = Math.max(
          0,
          Math.min(255, Math.round(fn(y * nx + x, c))),
        );
  const t = new T.DataTexture(
    data,
    nx,
    ny,
    channels === 1 ? T.RedFormat : T.RGFormat,
  );
  t.unpackAlignment = 1;
  t.wrapS = T.RepeatWrapping;
  t.minFilter = t.magFilter = T.LinearFilter;
  t.needsUpdate = true;
  if (U[name].value !== blank) U[name].value.dispose();
  U[name].value = t;
}
const vertexShader = `varying vec3 pos;varying vec2 st;
void main(){pos=position;st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const globe = new T.Mesh(
  new T.SphereGeometry(1, 256, 160).rotateY(-Math.PI / 2),
  new T.ShaderMaterial({ vertexShader, fragmentShader: frag, uniforms: U }),
);
globe.renderOrder = -3;
scene.add(globe);
scene.add(
  new T.Mesh(
    new T.SphereGeometry(1.19, 144, 96),
    new T.ShaderMaterial({
      vertexShader,
      uniforms: U,
      side: T.BackSide,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      fragmentShader: `varying vec3 pos;uniform vec3 sun;uniform float daynight;
 void main(){
 vec3 ray=normalize(pos-cameraPosition);
 vec3 nearPoint=cameraPosition-ray*dot(ray,cameraPosition);
 float h=length(nearPoint)-1.;
 if(h<0.)discard;
 float l=mix(1.,smoothstep(-.4,.65,dot(sun,normalize(nearPoint))),daynight);
 vec3 color=vec3(.19,.53,1.)*exp(-h*115.)+vec3(.035,.19,.59)*exp(-h*34.);
 gl_FragColor=vec4(color,.2+.6*l);}`,
    }),
  ),
);
const sky = new T.Mesh(
  new T.SphereGeometry(97, 48, 32),
  new T.MeshBasicMaterial({
    map: loader.load(BASE + "sky.jpg"),
    color: 0x3a4658,
    side: T.BackSide,
    depthWrite: false,
  }),
);
sky.renderOrder = -5;
scene.add(sky);
export const view = {
  lat: 30,
  lon: -40,
  zoom: 1,
  goalLat: 30,
  goalLon: -40,
  goalZoom: 1,
};
let hd = false;
function highRes() {
  if (software || hd || renderer.capabilities.maxTextureSize < 8192) return;
  hd = true;
  for (const k of ["dayMap", "nightMap"]) {
    const t = load(maps[k].replace("4", ""), () => {
      U[k].value.dispose();
      U[k].value = t;
    });
  }
}
export const pixelRatio = () => renderer.getPixelRatio();
// Keeps the globe centred in the space the panel leaves free.
export const inset = { left: 0, bottom: 0 };
export function resize() {
  renderer.setPixelRatio(
    software
      ? Math.min(1, 1350 / Math.max(innerHeight, innerWidth))
      : Math.min(devicePixelRatio, 2),
  );
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.setViewOffset(
    innerWidth,
    innerHeight,
    -inset.left / 2,
    inset.bottom / 2,
    innerWidth,
    innerHeight,
  );
  camera.updateProjectionMatrix();
}
let sunAt = 0;
function placeSun() {
  const date = new Date(),
    { x, y, z } = RotateVector(
      Rotation_EQJ_EQD(date),
      GeoVector("Sun", date, true),
    );
  U.sun.value.copy(
    vec(
      Math.atan2(z, Math.hypot(x, y)) / D,
      Math.atan2(y, x) / D - SiderealTime(date) * 15,
    ),
  );
}
export function render(dt) {
  if (Date.now() - sunAt > 5000) {
    sunAt = Date.now();
    placeSun();
  }
  const ease = 1 - Math.exp(-dt * 6);
  view.lat += (view.goalLat - view.lat) * ease;
  view.lon += wrap(view.goalLon - view.lon) * ease;
  view.zoom += (view.goalZoom - view.zoom) * ease;
  const free = (innerWidth - inset.left) / innerHeight,
    tall = 1 - inset.bottom / innerHeight;
  const size = Math.min(0.82 * tall, free * 0.9) * view.zoom;
  const distance = Math.sqrt(1 + 1 / (size * Math.tan(18 * D)) ** 2);
  camera.position.copy(vec(view.lat, view.lon, distance));
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  sky.position.copy(camera.position);
  if (view.zoom > 1.8) highRes();
  renderer.render(scene, camera);
}
// Screen position in CSS pixels, or null when hidden behind the globe.
const p = new V();
export function project(v) {
  if (v.dot(camera.position) < 1) {
    const ray = p.copy(v).sub(camera.position).normalize();
    if (ray.cross(camera.position).length() < 1) return null;
  }
  p.copy(v).project(camera);
  if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || p.z > 1) return null;
  return [((p.x + 1) * innerWidth) / 2, ((1 - p.y) * innerHeight) / 2];
}
// Latitude and longitude under a screen position, or null when off the globe.
const caster = new T.Raycaster(),
  unit = new T.Sphere(new V(), 1);
export function unproject(x, y) {
  caster.setFromCamera(
    new T.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2),
    camera,
  );
  const hit = caster.ray.intersectSphere(unit, new V());
  return hit && geo(hit);
}
