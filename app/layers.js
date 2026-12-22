import * as T from "three";
import { twoline2satrec, propagate, gstime, eciToGeodetic } from "satellite.js";
import { scene, vec, V, D, U, camera, geo } from "./world";

export const categories = {
  "Natural Earth":
    "Atmosphere|Clouds|Aurora|Wind|Ocean currents|Temperature|Precipitation|Lightning|Hurricanes|Earthquakes|Volcanoes|Wildfires|Air quality|Pressure|Snow coverage|Vegetation|Ocean depth|Wildlife migration",
  "Human activity":
    "Commercial flights|Maritime shipping|Population|City lights|Global trade|Internet connectivity|Rail networks|Carbon emissions|Global migration|Time zones",
  Space:
    "Satellites|ISS|Space debris|Solar activity|Magnetic field|Moon|Solar eclipses|Meteor showers",
};
const groups = {},
  targets = [],
  animations = [];
function group(k) {
  if (!groups[k]) {
    const g = new T.Group();
    g.visible = false;
    scene.add(g);
    groups[k] = g;
  }
  return groups[k];
}
function animate(k, fn) {
  group(k);
  animations.push([k, fn]);
}
function line(k, pts, color, opacity = 0.55) {
  const o = new T.Line(
    new T.BufferGeometry().setFromPoints(pts),
    new T.LineBasicMaterial({ color, transparent: true, opacity }),
  );
  group(k).add(o);
  return o;
}
const sphere = new T.SphereGeometry(1, 10, 8);
function dot(k, position, color, size, title, details = "Illustration") {
  const o = new T.Mesh(sphere, new T.MeshBasicMaterial({ color }));
  o.position.copy(position);
  o.scale.setScalar(size);
  group(k).add(o);
  if (title) targets.push({ k, o, title, details });
  return o;
}
export const feeds = {};
const urls = {
  Earthquakes: [
    "quakes.json",
    "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson",
  ],
  Wildfires: [
    "fires.json",
    "https://eonet.gsfc.nasa.gov/api/v3/events?category=wildfires&status=open&limit=200",
  ],
  ISS: [
    "stations.txt",
    "https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=tle",
  ],
};
async function get(k, url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(8500) });
  if (!response.ok) throw Error(response.status);
  return k === "ISS" ? response.text() : response.json();
}
let orbit;
function setData(k, data, source) {
  if (k === "ISS") {
    const lines = data.trim().split(/\r?\n/),
      i = lines.findIndex((l) => l.startsWith("1 25544"));
    if (i < 0) return;
    orbit = twoline2satrec(lines[i], lines[i + 1]);
    feeds[k] = {
      source,
      date: new Date((orbit.jdsatepoch - 2440587.5) * 86400000),
    };
    return;
  }
  const quake = k === "Earthquakes";
  const events = quake
    ? data.features.map((f) => [
        f.geometry,
        "M" + f.properties.mag + " · " + (f.properties.place || "Earthquake"),
        f.properties.time,
      ])
    : data.events
        .map((e) => [e.geometry.at(-1), e.title, e.geometry.at(-1).date])
        .filter((e) => e[0].type === "Point");
  const g = group(k);
  for (const child of g.children) {
    child.material.dispose();
    if (child.geometry !== sphere) child.geometry.dispose();
  }
  g.clear();
  for (let i = targets.length - 1; i >= 0; i--)
    if (targets[i].k === k) targets.splice(i, 1);
  feeds[k] = {
    source,
    count: events.length,
    date: new Date(
      quake
        ? data.metadata.generated
        : Math.max(...events.map((e) => Date.parse(e[2]))),
    ),
  };
  events.forEach(
    (
      [
        {
          coordinates: [lon, lat],
        },
        name,
        date,
      ],
      i,
    ) => {
      const pos = vec(lat, lon, 1.004);
      const o = dot(
        k,
        pos,
        quake ? 0xffc24c : 0xff511e,
        0.009,
        name,
        new Date(date).toUTCString(),
      );
      o.userData.time = +new Date(date);
      if (quake) {
        const ring = new T.Mesh(
          new T.RingGeometry(0.925, 1, 48),
          new T.MeshBasicMaterial({
            color: 0xff9545,
            side: T.DoubleSide,
            transparent: true,
          }),
        );
        o.add(ring);
        o.lookAt(pos.clone().multiplyScalar(2));
      }
    },
  );
}
export async function refresh(k) {
  try {
    const data = await get(k, urls[k][1]);
    setData(k, data, "Online");
  } catch {
    if (!feeds[k]) setData(k, await get(k, import.meta.env.BASE_URL + urls[k][0]), "Snapshot");
  }
}
for (const k of Object.keys(urls)) {
  get(k, import.meta.env.BASE_URL + urls[k][0]).then((d) => setData(k, d, "Snapshot"));
}
for (const k of ["Earthquakes", "Wildfires"])
  animate(k, (t, s) => {
    group(k).children.forEach((o, i) => {
      o.visible = s.live || o.userData.time <= s.time;
      const a = T.MathUtils.euclideanModulo(0.46 * t + i * 0.35, 1);
      if (o.children.length) {
        o.children[0].scale.setScalar(1 + 7 * a);
        o.children[0].material.opacity = 1 - a;
      } else o.scale.setScalar(0.006 + 0.005 * Math.sin(5 * t + i) ** 2);
    });
  });
const station = new T.Group();
group("ISS").add(station);
targets.push({
  k: "ISS",
  o: station,
  title: "International Space Station",
  details: "SGP4 · CelesTrak",
});
function block(x, y, w, h, color) {
  const o = new T.Mesh(
    new T.BoxGeometry(w, h, 0.005),
    new T.MeshBasicMaterial({ color }),
  );
  o.position.set(x, y, 0);
  station.add(o);
}
block(0, 0, 0.102, 0.004, 0xffffff);
block(0, 0, 0.014, 0.04, 0xdce4ea);
for (const side of [-1, 1])
  for (let j = 0; j < 4; j++)
    for (const sign of [-1, 1]) {
      const x = side * (0.019 + j * 0.01);
      block(x, 0.018 * sign, 0.009, 0.029, 0xd7a15a);
      block(x, 0.018 * sign, 0.007, 0.028, 0x365ab3);
    }
animate("ISS", (_, s) => {
  const date = new Date(s.time),
    pos = orbit && propagate(orbit, date)?.position;
  station.visible = !!pos;
  if (!pos) return;
  const { latitude, longitude, height } = eciToGeodetic(pos, gstime(date));
  station.position.copy(vec(latitude / D, longitude / D, 1 + height / 6371));
  station.lookAt(0, 0, 0);
});
const hubs = [
  [41.88, -87.63],
  [35.68, 139.7],
  [51.5, -0.12],
  [40.7, -74],
  [25.2, 55.27],
  [1.3, 103.8],
  [48.85, 2.35],
  [-33.9, 151.2],
  [19.1, 72.9],
  [30, 31.2],
  [6.5, 3.38],
  [-23.55, -46.63],
  [-26.2, 28],
  [39.9, 116.4],
  [34, -118],
  [52.5, 13.4],
  [41, 29],
  [40.4, -3.7],
  [-1.3, 36.8],
  [22.32, 114.17],
  [13.75, 100.5],
  [37.5, 127],
  [55.75, 37.6],
  [-34.6, -58.4],
];
const paths = {
  "Commercial flights": [
    [0, 1],
    [2, 3],
    [3, 6],
    [4, 8],
    [5, 7],
    [2, 4],
    [2, 12],
    [9, 8],
    [6, 10],
    [3, 11],
    [14, 1],
    [13, 15],
    [16, 4],
    [17, 11],
    [18, 9],
    [4, 5],
    [1, 19],
    [20, 4],
    [16, 18],
    [22, 13],
    [20, 21],
    [6, 9],
    [11, 23],
    [9, 15],
    [10, 12],
    [8, 19],
    [3, 14],
    [15, 21],
    [16, 17],
  ],
  "Maritime shipping": [
    [
      [18, -78],
      [10, -80],
      [9.35, -79.92],
      [9.1, -79.7],
      [8.9, -79.5],
      [7, -79],
      [4, -82],
      [13, -105],
    ],
    [
      [51, 2],
      [49, -7],
      [37, -12],
      [20, -20],
      [5, -16],
      [-15, 5],
      [-35, 17],
    ],
    [
      [30, 32.6],
      [13, 43],
      [12, 51],
      [6, 78],
      [5, 94],
      [1, 104],
      [21, 115],
    ],
    [
      [40, -73],
      [45, -40],
      [49, -6],
    ],
    [
      [35, 141],
      [40, 180],
      [34, -120],
    ],
  ],
  "Global trade": [
    [3, 13],
    [1, 14],
    [5, 8],
    [9, 15],
    [2, 3],
    [11, 17],
    [9, 4],
    [10, 6],
    [8, 12],
  ],
  "Internet connectivity": [
    [3, 2],
    [1, 14],
    [11, 10],
    [7, 5],
    [12, 8],
    [17, 3],
    [4, 8],
    [8, 5],
  ],
  "Rail networks": [
    [2, 6, 15, 22],
    [17, 6],
    [9, 16],
    [13, 19],
    [3, 0, 14],
    [4, 8],
  ],
  "Global migration": [
    [18, 4],
    [10, 2],
    [11, 3],
    [8, 4],
    [13, 7],
    [16, 15],
  ],
  "Wildlife migration": [
    [
      [65, -15],
      [32, -21],
      [0, -20],
      [-60, 0],
    ],
    [
      [57, 15],
      [32, 32],
      [4, 34],
      [-30, 24],
    ],
  ],
  "Ocean currents": [
    [
      [23, -80],
      [34, -75],
      [44, -48],
      [56, -15],
      [66, 4],
    ],
    [
      [18, -20],
      [14, -45],
      [20, -72],
    ],
    [
      [5, 85],
      [-15, 51],
      [-37, 24],
    ],
    [
      [34, 144],
      [42, 178],
      [36, -128],
    ],
    [
      [4, 1],
      [-22, 10],
      [-34, 14],
    ],
  ],
  Hurricanes: [
    [
      [12, -65],
      [14, -74],
      [18, -81],
      [22, -84],
      [26.7, -82.2],
      [29, -81],
      [33, -79],
    ],
  ],
};
export const ianStart = Date.parse("2022-09-23T00:00Z"),
  ianEnd = Date.parse("2022-10-01T00:00Z");
for (const [k, routes] of Object.entries(paths))
  routes.forEach((route, i) => {
    const flight = k === "Commercial flights",
      storm = k === "Hurricanes",
      ship = k === "Maritime shipping";
    const color = storm
      ? 0xffbb65
      : ship
        ? 0x40e7ff
        : flight
          ? 0xffdfaa
          : k === "Ocean currents"
            ? 0x51faff
            : 0x8bffd8;
    const points = route.map((a) => vec(...(Array.isArray(a) ? a : hubs[a])));
    function sample(t) {
      const v = t * (points.length - 1),
        idx = Math.min(points.length - 2, Math.floor(v));
      return points[idx]
        .clone()
        .lerp(points[idx + 1], v - idx)
        .normalize()
        .multiplyScalar(
          1.006 +
            (flight ? 0.075 : k === "Global trade" ? 0.2 : 0) *
              Math.sin(t * Math.PI),
        );
    }
    line(
      k,
      Array.from({ length: 121 }, (_, j) => sample(j / 120)),
      color,
      flight ? 0.31 : 0.67,
    );
    const title =
      i === 0
        ? flight
          ? "Chicago → Tokyo"
          : ship
            ? "Panama Canal transit"
            : storm
              ? "Hurricane Ian"
              : k
        : k + " · " + (i + 1);
    const o = dot(
      k,
      sample(0),
      color,
      storm ? 0.016 : 0.009,
      title,
      storm ? "Illustrated 2022 track" : "Simulated route",
    );
    if (storm) {
      for (let j = 0; j < 5; j++) {
        const arm = new T.Line(
          new T.BufferGeometry().setFromPoints(
            Array.from(
              { length: 70 },
              (_, a) =>
                new V(
                  Math.sin(a * 0.073 + j * 1.257) * a * 0.09,
                  Math.cos(a * 0.073 + j * 1.257) * a * 0.09,
                  -a * 0.004,
                ),
            ),
          ),
          new T.LineBasicMaterial({ color: 0xffffff }),
        );
        o.add(arm);
      }
    }
    const trail = Array.from(
      { length: flight ? 14 : k === "Ocean currents" ? 24 : 0 },
      () => dot(k, sample(0), color, 0.003),
    );
    animate(k, (t, s) => {
      const progress =
        storm && s.time >= ianStart && s.time <= ianEnd
          ? (s.time - ianStart) / (ianEnd - ianStart)
          : T.MathUtils.euclideanModulo(
              t / (storm ? 35 : 58 + i) + i * 0.631 + 0.17,
              1,
            );
      o.position.copy(sample(progress));
      if (storm) {
        o.lookAt(0, 0, 0);
        o.rotateZ(t * 1.7);
      }
      trail.forEach((a, j) => {
        a.position.copy(sample(Math.max(0, progress - (j + 1) * 0.004)));
        a.scale.setScalar(0.005 * (1 - j / trail.length));
      });
    });
  });
for (const [lat, lon, name] of [
  [37.75, 15, "Etna"],
  [40.8, 14.4, "Vesuvius"],
  [19.4, -155.3, "Kīlauea"],
  [64, -19, "Hekla"],
  [-7.54, 110.4, "Merapi"],
  [35.36, 138.73, "Fuji"],
  [-1.52, 29.25, "Nyiragongo"],
  [19, -98.6, "Popocatépetl"],
  [14.38, -90.6, "Pacaya"],
  [46.2, -122.2, "Mount St. Helens"],
  [13.26, 123.68, "Mayon"],
])
  dot(
    "Volcanoes",
    vec(lat, lon, 1.005),
    0xff7032,
    0.016,
    name,
    "Volcano · activity status unavailable",
  );
hubs.forEach(([lat, lon], i) => {
  const column = new T.Mesh(
    new T.CylinderGeometry(0.009, 0.013, 0.11 + 0.06 * Math.sin(i), 8),
    new T.MeshBasicMaterial({ color: 0xffce82 }),
  );
  column.position.copy(vec(lat, lon, 1.05));
  column.quaternion.setFromUnitVectors(
    new V(0, 1, 0),
    column.position.clone().normalize(),
  );
  group("Population").add(column);
});
for (let i = 0; i < 24; i++)
  for (const r of [1.35, 1.85]) {
    line(
      "Magnetic field",
      Array.from({ length: 120 }, (_, j) =>
        vec(j - 60, i * 15, r * Math.cos((j - 60) * D) ** 2),
      ),
      0x32caff,
      0.5,
    );
  }
// GPU particles use the original position as a seed for each flow or orbit.
for (const [k, count, size, color, move] of [
  [
    "Wind",
    140000,
    1.65,
    "a5faff",
    "a+=time*.046*cos(6.*b); b+=.069*sin(7.*a+8.*b)+.025*sin(14.*b+time*.3);",
  ],
  [
    "Precipitation",
    34000,
    2,
    "60cfff",
    "r+=.025*fract(z-time*1.5); if(sin(12.*a)+sin(16.*b)<1.1)r=0.;",
  ],
  ["Lightning", 580, 7, "fff1c2", "if(sin(z*198.+time*4.)<.9997)r=0.;"],
  [
    "Satellites",
    3200,
    2.6,
    "92eeff",
    "r+=.09+.35*z;a+=time*.06;b=sin(b*3.+time*.04)*1.32;",
  ],
  ["Space debris", 12000, 1.5, "ffc477", "r+=.05+.21*z;a+=time*.028;"],
  ["Solar activity", 9500, 1.8, "ffd492", "r+=z*2.;a+=time*.12;"],
  ["Meteor showers", 95, 4, "fff7e7", "a+=time*1.7;r+=.4*fract(z-time*.46);"],
]) {
  const seeds = Float32Array.from({ length: count * 3 }, () => Math.random());
  const geom = new T.BufferGeometry();
  geom.setAttribute("position", new T.BufferAttribute(seeds, 3));
  const material = new T.ShaderMaterial({
    uniforms: {
      time: U.phase,
      tint: { value: new T.Color("#" + color) },
      size: { value: size },
    },
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `
 uniform float time,size;
 void main(){
 float a=position.x*6.283,b=asin(2.*position.y-1.),z=position.z,r=1.014;
 ${move}
 vec3 p=r*vec3(sin(a)*cos(b),sin(b),cos(a)*cos(b));
 gl_PointSize=size*(.6+.6*z);gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
 }`,
    fragmentShader: `uniform vec3 tint;void main(){gl_FragColor=vec4(tint,1.-smoothstep(.05,.51,length(gl_PointCoord-.5)));}`,
  });
  const particles = new T.Points(geom, material);
  particles.frustumCulled = false;
  group(k).add(particles);
}
export function findTarget(name) {
  return targets.find((t) => t.title === name);
}
export function pick(x, y) {
  let best = 18,
    chosen;
  for (const target of targets) {
    const { k, o } = target;
    if (!groups[k].visible || !o.visible) continue;
    const v = o.position.clone(),
      ray = v.clone().sub(camera.position).normalize();
    if (
      camera.position.dot(v) < 1 &&
      camera.position.clone().cross(ray).length() < 1
    )
      continue;
    v.project(camera);
    const distance = Math.hypot(
      ((v.x + 1) * innerWidth) / 2 - x,
      ((1 - v.y) * innerHeight) / 2 - y,
    );
    if (distance < best) {
      chosen = target;
      best = distance;
    }
  }
  return chosen;
}
export function layers(s) {
  for (const [key, g] of Object.entries(groups))
    g.visible = s.layers.has(key) && s.cut < 3;
  for (const [k, fn] of animations) if (groups[k].visible) fn(s.elapsed, s);
}
