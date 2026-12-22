import * as T from "three";
import {
  GeoVector,
  Rotation_EQJ_EQD,
  RotateVector,
  SiderealTime,
} from "astronomy-engine";
import frag from "./surface.glsl?raw";
export const D = Math.PI / 180,
  V = T.Vector3;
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
  camera = new T.PerspectiveCamera(36, 1, 0.001, 120);
const canvas = document.querySelector("canvas");
if (!canvas.getContext("webgl2", { alpha: true, antialias: false })) {
  document.querySelector("#loading small").textContent =
    "WebGL 2 is unavailable. Enable hardware acceleration to explore Earth.";
  throw Error("WebGL 2 required");
}
const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: false });
const gl = renderer.getContext(),
  debug = gl.getExtension("WEBGL_debug_renderer_info");
const software =
  debug &&
  /swiftshader|llvmpipe|software/i.test(
    gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
  );
const loader = new T.TextureLoader();
let count = 0;
function load(file) {
  const map = loader.load(
    import.meta.env.BASE_URL + file,
    () => {
      if (++count === 6) document.querySelector("#loading").style.opacity = 0;
    },
    undefined,
    () => {
      document.querySelector("#loading small").textContent =
        "A surface texture failed to load. Refresh to retry.";
    },
  );
  map.wrapS = T.RepeatWrapping;
  return map;
}
const maps = {
  dayMap: "daymap4.jpg",
  cloudMap: "clouds4.jpg",
  nightMap: "nightmap4.jpg",
  waterMap: "water.png",
  heightMap: "height.jpg",
  depthMap: "depth.jpg",
};
export const U = {};
for (const [name, url] of Object.entries(maps)) U[name] = { value: load(url) };
for (const name of "air clouds lights phase season cut waterline aurora snow green depth pressure heat eclipse zones smog co2 ancient mode".split(
  " ",
))
  U[name] = { value: 0 };
U.sun = { value: new V() };
U.luna = { value: new V() };
const vertexShader = `varying vec3 pos;varying vec2 st;
void main(){pos=position;st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const globe = new T.Mesh(
  new T.SphereGeometry(1, 256, 160).rotateY(-Math.PI / 2),
  new T.ShaderMaterial({
    vertexShader,
    fragmentShader: frag,
    uniforms: U,
    transparent: true,
  }),
);
scene.add(globe);
globe.renderOrder = -3;
const halo = new T.Mesh(
  new T.SphereGeometry(1.19, 144, 96),
  new T.ShaderMaterial({
    vertexShader,
    uniforms: U,
    side: T.BackSide,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    fragmentShader: `varying vec3 pos;uniform vec3 sun;uniform float air;
 void main(){
 vec3 ray=normalize(pos-cameraPosition);
 vec3 nearPoint=cameraPosition-ray*dot(ray,cameraPosition);
 float h=length(nearPoint)-1.;
 if(h<0.)discard;
 float l=smoothstep(-.4,.65,dot(sun,normalize(nearPoint)));
 vec3 color=vec3(.19,.53,1.)*exp(-h*115.)+vec3(.035,.19,.59)*exp(-h*28.)+vec3(.37,.65,1.)*exp(-h*450.);
 gl_FragColor=vec4(color,air*(.25+.75*l));}`,
  }),
);
scene.add(halo);
const sky = new T.Mesh(
  new T.SphereGeometry(97, 48, 32),
  new T.ShaderMaterial({
    vertexShader,
    uniforms: { stars: { value: loader.load(import.meta.env.BASE_URL + "sky.jpg") } },
    side: T.BackSide,
    depthWrite: false,
    fragmentShader: `varying vec2 st;uniform sampler2D stars;void main(){vec3 s=texture2D(stars,st).rgb;gl_FragColor=vec4(vec3(.004,.009,.019)+s*vec3(.29,.37,.48),1.);}`,
  }),
);
sky.rotation.z = 0.43;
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
const moon = new T.Mesh(
  new T.SphereGeometry(0.273, 72, 48),
  new T.MeshStandardMaterial({ map: loader.load(import.meta.env.BASE_URL + "moon.jpg") }),
);
const light = new T.DirectionalLight(0xffffff, 2.3);
scene.add(moon, light, new T.AmbientLight(0xbaceff, 0.22));
export const rings = new T.Group(),
  inside = new T.Group();
scene.add(rings, inside);
for (let i = 0; i < 90; i++) {
  const r = 1.27 + i * 0.009;
  if (i > 58 && i < 64) continue;
  const band = new T.Mesh(
    new T.RingGeometry(r, r + 0.008, 180),
    new T.MeshBasicMaterial({
      color: i % 4 ? 0xe7cfa3 : 0x91adc8,
      transparent: true,
      opacity: 0.2 + Math.random() * 0.5,
      side: T.DoubleSide,
    }),
  );
  band.rotation.x = Math.PI / 2;
  rings.add(band);
}
export const strata = [
  "Atmosphere",
  "Clouds",
  "Oceans",
  "Continental crust",
  "Mantle",
  "Outer core",
  "Inner core",
];
const radii = [1, 0.97, 0.55, 0.19, 0];
for (let i = 0; i < 4; i++) {
  const group = new T.Group();
  const mat = new T.MeshStandardMaterial({
    color: [0x885d44, 0xe25419, 0xffad24, 0xfff8ba][i],
    emissive: [0x301208, 0x8c1f04, 0xff6400, 0xffca51][i],
    side: T.DoubleSide,
  });
  const shell = new T.Mesh(
    new T.SphereGeometry(radii[i] - 0.002, 128, 72, Math.PI, Math.PI * 1.5),
    mat,
  );
  // Leave the positive x,z quadrant open.
  group.add(shell);
  for (const angle of [0, -Math.PI / 2]) {
    const wall = new T.Mesh(
      new T.RingGeometry(radii[i + 1], radii[i], 90, 1, -Math.PI / 2, Math.PI),
      mat,
    );
    wall.rotation.y = angle;
    group.add(wall);
  }
  inside.add(group);
}
export const view = {
  lat: 21,
  lon: 28,
  zoom: 1,
  goalLat: 21,
  goalLon: 28,
  goalZoom: 1,
};
let hd = false;
export function highRes() {
  if (software || hd || renderer.capabilities.maxTextureSize < 8192) return;
  hd = true;
  for (const k of ["dayMap", "cloudMap", "nightMap"]) {
    const t = loader.load(import.meta.env.BASE_URL + maps[k].replace("4", ""), () => {
      U[k].value.dispose();
      U[k].value = t;
    });
    t.wrapS = T.RepeatWrapping;
  }
}
export function resize() {
  renderer.setPixelRatio(
    software
      ? Math.min(1, 1350 / Math.max(innerHeight, innerWidth))
      : Math.min(devicePixelRatio, 1.75),
  );
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.setViewOffset(
    innerWidth,
    innerHeight,
    0,
    Math.min(45, innerHeight * 0.052),
    innerWidth,
    innerHeight,
  );
  camera.updateProjectionMatrix();
}
resize();
window.addEventListener("resize", resize);
let lastTime = -Infinity,
  solar,
  initial;
export function render(s, dt) {
  if (count < 6) return;
  const { time, mode, layers: L, experiment: x, cut } = s;
  if (Math.abs(time - lastTime) > 2000) {
    const date = new Date(time),
      matrix = Rotation_EQJ_EQD(date),
      sid = SiderealTime(date) * 15;
    function ephem(body) {
      const { x, y, z } = RotateVector(matrix, GeoVector(body, date, true));
      return vec(
        Math.atan2(z, Math.hypot(x, y)) / D,
        Math.atan2(y, x) / D - sid,
        Math.hypot(x, y, z) * 23481,
      );
    }
    solar = geo(ephem("Sun"));
    initial ??= solar;
    moon.position.copy(ephem("Moon"));
    moon.lookAt(0, 0, 0);
    U.luna.value.copy(moon.position);
    lastTime = time;
  }
  const real = s.solar || L.has("Solar eclipses");
  const lat =
    x === "No axial tilt" ? 0 : real ? solar[0] : 32 + solar[0] - initial[0];
  const lon =
    solar[1] +
    (real ? 0 : -49 - initial[1]) -
    (x === "Double rotation" ? (time - s.start) / 240000 : 0);
  U.sun.value.copy(vec(lat, lon));
  light.position.copy(U.sun.value);
  moon.visible = L.has("Moon");
  rings.visible = x === "Planetary rings";
  inside.visible = cut >= 3;
  inside.children.forEach((obj, i) => (obj.visible = i >= cut - 3));
  globe.visible = cut <= 3;
  globe.material.depthWrite = mode !== 6;
  const values = {
    mode,
    ancient: +(x === "Pangaea"),
    phase: s.elapsed,
    season: solar[0] / 23.5,
    cut: cut >= 3 ? 1 : 0,
    waterline:
      cut >= 3 || x === "Drained oceans"
        ? -1
        : x === "Sea level +100 m"
          ? 1
          : 0,
    air: +(L.has("Atmosphere") && cut < 1),
    clouds: L.has("Clouds") && cut < 2 ? s.cloud : 0,
    lights: +(L.has("City lights") && x !== "Lights out"),
  };
  for (const [k, l] of Object.entries({
    aurora: "Aurora",
    snow: "Snow coverage",
    green: "Vegetation",
    depth: "Ocean depth",
    heat: "Temperature",
    pressure: "Pressure",
    zones: "Time zones",
    smog: "Air quality",
    co2: "Carbon emissions",
    eclipse: "Solar eclipses",
  }))
    values[k] = +L.has(l);
  for (const [k, val] of Object.entries(values)) U[k].value = val;
  const ease = 1 - Math.exp(-dt * (s.auto ? 1.1 : 6));
  view.lat += (view.goalLat - view.lat) * ease;
  view.lon += wrap(view.goalLon - view.lon) * ease;
  view.zoom += (view.goalZoom - view.zoom) * ease;
  const size =
    Math.min(
      0.77,
      innerHeight <= 580 ? 0.63 : 1 - 252 / innerHeight,
      camera.aspect * 0.92,
    ) * view.zoom;
  const distance = Math.sqrt(1 + 1 / (size * Math.tan(18 * D)) ** 2);
  camera.position.copy(vec(view.lat, view.lon, distance));
  camera.lookAt(0, 0, 0);
  sky.position.copy(camera.position);
  field.position.copy(camera.position);
  sky.visible = field.visible = s.stars;
  if (view.zoom > 1.55 && s.detail && !s.auto) highRes();
  renderer.render(scene, camera);
}
