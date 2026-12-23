import { terrain, detailUniforms } from "./terrain";
import { constellation } from "./orbit";
import * as T from "three";
import {
  GeoVector,
  Rotation_EQJ_EQD,
  RotateVector,
  SiderealTime,
} from "astronomy-engine";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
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
  camera = new T.PerspectiveCamera(36, 1, 0.004, 120);
const canvas = document.querySelector("canvas");
const fatal = (text) =>
  (document.querySelector("#loading small").textContent = text);
if (!canvas.getContext("webgl2", { alpha: true, antialias: false })) {
  fatal("WebGL 2 is unavailable. Turn on hardware acceleration to continue.");
  throw Error("WebGL 2 required");
}
const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: false });
// Shaders here write final colours, so nothing converts them again.
renderer.outputColorSpace = T.LinearSRGBColorSpace;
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
export const U = {
  ...detailUniforms,
  art: { value: 0 },
  night: { value: 0 },
  skyCloud: { value: load("clouds4.jpg") },
  sun: { value: new V() },
};
for (const [name, file] of Object.entries(maps))
  U[name] = {
    value: load(file, () => {
      if (++loaded === 4)
        document.querySelector("#loading").classList.add("done");
    }),
  };
const blank = new T.DataTexture(new Uint8Array(4), 1, 1);
blank.needsUpdate = true;
for (const k of [
  "cloudMap",
  "tempMap",
  "rainMap",
  "radarMap",
  "irMap",
  "skinMap",
])
  U[k] = { value: blank };
for (const k of [
  "daynight",
  "lights",
  "clouds",
  "observed",
  "heat",
  "rain",
  "time",
])
  U[k] = { value: 0 };
// west, north, width, height in degrees
U.radarBox = { value: new T.Vector4(0, 0, 1, 1) };
export const maxTexture = renderer.capabilities.maxTextureSize;
export function byteTexture(name, nx, ny, bytes) {
  const t = new T.DataTexture(bytes, nx, ny, T.RedFormat);
  t.unpackAlignment = 1;
  t.wrapS = T.RepeatWrapping;
  t.minFilter = t.magFilter = T.LinearFilter;
  t.needsUpdate = true;
  if (U[name].value !== blank) U[name].value.dispose();
  U[name].value = t;
}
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
const halo = new T.Mesh(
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
 vec3 color=vec3(.19,.53,1.)*exp(-h*115.)+vec3(.035,.19,.59)*exp(-h*31.)+vec3(.3,.56,1.)*exp(-h*450.);
 gl_FragColor=vec4(color,.24+.72*l);}`,
  }),
);
scene.add(halo);
const sky = new T.Mesh(
  new T.SphereGeometry(97, 48, 32),
  new T.ShaderMaterial({
    vertexShader,
    uniforms: {
      stars: { value: loader.load(import.meta.env.BASE_URL + "sky.jpg") },
    },
    side: T.BackSide,
    depthWrite: false,
    fragmentShader: `varying vec2 st;uniform sampler2D stars;void main(){vec3 s=texture2D(stars,st).rgb;gl_FragColor=vec4(vec3(.004,.009,.019)+s*vec3(.39,.51,.7),1.);}`,
  }),
);
sky.rotation.z = 0.43;
sky.rotation.x = -0.51;
scene.add(sky);
const stars = [];
for (let i = 0; i < 28000; i++)
  stars.push(...new V().randomDirection().multiplyScalar(88).toArray());
const dust = new T.BufferGeometry();
dust.setAttribute("position", new T.Float32BufferAttribute(stars, 3));
const field = new T.Points(
  dust,
  new T.PointsMaterial({
    size: 1.3,
    sizeAttenuation: false,
    color: 0xb5d7ff,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  }),
);
scene.add(field);
field.renderOrder = -5;
export const moon = new T.Mesh(
  new T.SphereGeometry(0.273, 72, 48),
  new T.MeshStandardMaterial({
    map: loader.load(import.meta.env.BASE_URL + "moon.jpg"),
  }),
);
const light = new T.DirectionalLight(0xffffff, 3.4);
scene.add(moon, light, new T.AmbientLight(0xbaceff, 0.4));

const decoration = new T.Group(),
  motions = [];
scene.add(decoration);
constellation(decoration, motions);
export function shortcut(x, y) {
  caster.setFromCamera(
    { x: (x * 2) / innerWidth - 1, y: 1 - (y * 2) / innerHeight },
    camera,
  );
  if (
    moon.visible &&
    view.preset !== "Moon" &&
    caster.intersectObject(moon).length &&
    !unproject(x, y)
  )
    return "Moon";
  if (decoration.visible) {
    const point = caster.ray.intersectSphere(unit, new V());
    const reach = point ? point.distanceTo(camera.position) : Infinity;
    if (
      caster
        .intersectObject(decoration, true)
        .some((h) => h.object.isMesh && h.distance < reach)
    )
      return "Orbit";
  }
}
export const view = {
  lat: 28,
  lon: 26,
  zoom: 0.96,
  goalLat: 28,
  goalLon: 26,
  goalZoom: 1,
  pace: 2,
  preset: "Earth",
};
let hd = false;
function highRes() {
  if (
    software ||
    innerWidth < 680 ||
    hd ||
    renderer.capabilities.maxTextureSize < 8192
  )
    return;
  hd = true;
  for (const k of ["dayMap", "nightMap"]) {
    const t = load(maps[k].replace("4", ""), () => {
      U[k].value.dispose();
      U[k].value = t;
    });
  }
}
// Bloom makes lights glow. Only colours brighter than 1 count as lights, so
// the surface and the data maps keep their exact colours. Quality drops by itself on slow devices.
const composer = new EffectComposer(
  renderer,
  new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: 4 }),
);
const bloom = new UnrealBloomPass(new T.Vector2(1, 1), 0.5, 0.5, 1);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(bloom);
let quality = 1;
export const slow = () => software || quality < 0.6;
export const pixelRatio = () => renderer.getPixelRatio();
// Keeps the globe centred in the space the interface leaves free.
export const inset = { top: 0, bottom: 0 };
export function resize() {
  const ratio = software
    ? Math.min(1, 1350 / Math.max(innerHeight, innerWidth))
    : Math.max(0.75, Math.min(devicePixelRatio, 2) * quality);
  renderer.setPixelRatio(ratio);
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setPixelRatio(ratio);
  composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.setViewOffset(
    innerWidth,
    innerHeight,
    0,
    (inset.bottom - inset.top) / 2,
    innerWidth,
    innerHeight,
  );
  camera.updateProjectionMatrix();
}
let frames = 0,
  spent = 0;
function adapt(dt) {
  if (software || document.hidden) return;
  frames++;
  spent += dt;
  if (frames < 90) return;
  if (spent / frames > 1 / 32 && quality > 0.45) {
    quality -= 0.2;
    bloom.enabled = quality > 0.5;
    resize();
  }
  frames = spent = 0;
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
  if (view.preset !== "Earth" && Date.now() - sunAt > 5000) {
    sunAt = Date.now();
    placeSun();
  }
  adapt(dt);
  U.time.value += dt;
  const ease = 1 - Math.exp(-dt * view.pace);
  view.lat += (view.goalLat - view.lat) * ease;
  view.lon += wrap(view.goalLon - view.lon) * ease;
  // Zoom moves in proportion, so near and far feel equally smooth.
  view.zoom *= (view.goalZoom / view.zoom) ** ease;
  const free = innerWidth / innerHeight,
    tall = 1 - (inset.bottom + inset.top) / innerHeight;
  const size =
    Math.max(0.24, Math.min(0.774, 0.99 * tall, free * 0.87)) * view.zoom;
  const height = Math.sqrt(1 + 1 / (size * Math.tan(18 * D)) ** 2) - 1;
  // Tilt towards the horizon when close.
  const lunar = view.preset === "Moon";
  const pitch = lunar ? 0 : 40 * D * T.MathUtils.smoothstep(view.zoom, 2.5, 10);
  const up = vec(view.lat, view.lon),
    north = vec(view.lat + 90, view.lon);
  camera.position
    .copy(up)
    .addScaledVector(up, height * Math.cos(pitch))
    .addScaledVector(north, -height * Math.sin(pitch));
  camera.up.copy(north);
  camera.lookAt(up);
  camera.updateMatrixWorld();
  sky.position.copy(camera.position);
  field.position.copy(camera.position);
  const art = view.preset === "Earth";
  U.art.value = +art;
  U.night.value = +(view.preset === "Night");
  if (art) {
    U.sun.value
      .copy(vec(27, -49))
      .lerp(
        vec(view.lat + 12, view.lon - 40),
        T.MathUtils.smoothstep(view.zoom, 2, 5),
      )
      .normalize();
    U.daynight.value = 1;
    sunAt = 0;
  }
  terrain(
    !lunar && view.preset !== "Night",
    view.zoom,
    view.lat,
    wrap(view.lon),
    dt,
  );
  decoration.visible = art && view.zoom < 1.55;
  if (decoration.visible) motions.forEach((fn) => fn(U.time.value));
  globe.visible = halo.visible = !lunar;
  moon.visible = lunar || art;
  moon.scale.setScalar(lunar ? 1 / 0.273 : 1);
  if (lunar) {
    moon.position.set(0, 0, 0);
    moon.rotation.set(0, -Math.PI / 2, 0);
    light.position.copy(vec(24, -52));
  } else if (art) {
    light.position.copy(U.sun.value);
    const basis = vec(28, 26),
      right = vec(0, 116),
      vertical = basis.clone().cross(right);
    moon.position
      .copy(basis.multiplyScalar(-5))
      .addScaledVector(right, camera.aspect < 1 ? 1.28 : 3.62)
      .addScaledVector(vertical, camera.aspect < 1 ? 2.28 : 1.65);
    moon.lookAt(0, 0, 0);
  }
  if (view.zoom > 1.8 && !lunar) highRes();
  if (software || !bloom.enabled) renderer.render(scene, camera);
  else composer.render(dt);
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
