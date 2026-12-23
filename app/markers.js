import * as T from "three";
import {
  scene,
  vec,
  V,
  D,
  U,
  project,
  pixelRatio,
  camera,
  view,
  slow,
} from "./world";

const clock = { value: 0 },
  epoch = Date.now(),
  ratio = { value: 1 },
  // World size of one CSS pixel at distance 1.
  pixel = { value: 0.001 };
export const tickClock = () => {
  clock.value = (Date.now() - epoch) / 1000;
  ratio.value = pixelRatio();
  pixel.value = (2 * Math.tan(18 * D)) / innerHeight;
};
const colour = (c) => ({
  value: new T.Color().setStyle(c, T.LinearSRGBColorSpace),
});

// Shared motion: along the last reported course, at the last reported speed.
// motion = angular speed, fix time, longest extrapolation, lifetime.
const MOVE = `
uniform float now,pixel;
float along(vec4 m){return m.x*clamp(now-m.y,0.,m.z);}
vec3 travel(vec3 p,vec3 d,float a){return p*cos(a)+d*length(p)*sin(a);}
float fresh(vec4 m){return m.w>0.?1.-smoothstep(m.w*.55,m.w,now-m.y):1.;}`;

// Overlapping lights keep the brightest value instead of adding up to white.
const BRIGHTEST = {
  blending: T.CustomBlending,
  blendEquation: T.MaxEquation,
  blendSrc: T.OneFactor,
  blendDst: T.OneFactor,
};
const TRAIL = 9;
const strip = (() => {
  const at = [],
    index = [];
  for (let i = 0; i <= TRAIL; i++) at.push(-1, i / TRAIL, 0, 1, i / TRAIL, 0);
  for (let i = 0; i < TRAIL; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  return { at: new T.Float32BufferAttribute(at, 3), index };
})();
const NEAR = 700;

// Items: {lat, lon, alt (earth radii), heading (deg), speed (m/s), time (ms), ...details}
export class Markers {
  constructor({ color, dot, model, size = 30, trail, storm }) {
    this.items = [];
    this.trail = trail;
    this.dot = dot;
    this.size = size;
    this.shown = { value: 0 };
    this.close = { value: 0 };
    this.group = new T.Group();
    scene.add(this.group);
    const uniforms = {
      now: clock,
      ratio,
      pixel,
      time: U.time,
      shown: this.shown,
      close: this.close,
      size: { value: dot },
      power: { value: 1 },
      tint: colour(color),
      sun: U.sun,
      daynight: U.daynight,
    };
    this.uniforms = uniforms;
    this.points = new T.Points(
      new T.BufferGeometry(),
      new T.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        ...(storm ? {} : BRIGHTEST),
        vertexShader: `attribute vec3 dir;attribute vec4 motion;
 uniform float size,ratio;varying float age;varying float side;${MOVE}
 void main(){
 vec3 p=travel(position,dir,along(motion));
 age=fresh(motion);side=position.y<0.?-1.:1.;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);gl_PointSize=size*ratio;}`,
        fragmentShader: storm
          ? `uniform vec3 tint;uniform float shown,time;varying float side;
 void main(){
 vec2 q=(gl_PointCoord-.5)*2.;float r=length(q);if(r>1.)discard;
 // Counter-clockwise in the north, clockwise in the south.
 float a=atan(-q.y,q.x)*side;
 float arms=.5+.5*sin(3.*a+9.*log(r+.08)-time*3.4);
 float eye=smoothstep(.07,.15,r);
 float body=smoothstep(.15,.85,arms+.5*(1.-r))*(1.-smoothstep(.55,1.,r))*eye;
 float ring=(1.-smoothstep(.02,.05,abs(r-.13)));
 gl_FragColor=vec4(mix(tint,vec3(1.),body*.55),max(body,ring)*shown);}`
          : `uniform vec3 tint;uniform float shown,close,power;varying float age;
 void main(){
 float r=length(gl_PointCoord-.5)*2.;
 float core=1.-smoothstep(.22,.46,r),halo=exp(-r*r*5.)*(1.-smoothstep(.75,1.,r));
 gl_FragColor=vec4(mix(tint,vec3(1.),core*.65*power*power)*(core*1.7+halo*.5),1.)*age*shown*power*(1.-close*.6);}`,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.group.add(this.points);
    if (trail) {
      this.ribbon = new T.Mesh(
        this.ribbonGeometry(0),
        new T.ShaderMaterial({
          uniforms: {
            ...uniforms,
            reach: { value: trail.seconds },
            cap: { value: trail.pixels },
            wide: { value: trail.width },
          },
          transparent: true,
          depthWrite: false,
          side: T.DoubleSide,
          ...BRIGHTEST,
          vertexShader: `attribute vec3 from;attribute vec3 dir;attribute vec4 motion;
 uniform float reach,cap,wide,close;varying float vt;varying float vs;varying float vage;${MOVE}
 void main(){
 float t=position.y,s=position.x;vt=t;vs=s;vage=fresh(motion);
 float a=along(motion);
 vec3 head=travel(from,dir,a);
 float px=pixel*distance(cameraPosition,head);
 float len=min(motion.x*reach,cap*px*(1.+close));
 vec3 p=travel(from,dir,a-t*len);
 vec3 ahead=travel(from,dir,a-t*len+.0005)-p;
 vec3 side=normalize(cross(ahead,p));
 p+=side*s*px*wide*(.35+${trail.wake ? "t*4.*(.3+close)" : ".65*(1.-t)"});
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
          fragmentShader: `uniform vec3 tint;uniform float shown,power;varying float vt;varying float vs;varying float vage;
 void main(){
 // Antialiasing can push these past their range on very thin triangles.
 float t=clamp(vt,0.,1.),s=clamp(vs,-1.,1.),age=clamp(vage,0.,1.);
 float a=(1.-t)*(1.-t)*${trail.wake ? "(.25+.75*smoothstep(.45,.95,abs(s)))" : "(1.-abs(s)*.8)"};
 gl_FragColor=vec4(mix(tint,vec3(1.),.35*(1.-t)),1.)*a*age*shown*power*${trail.wake ? ".55" : ".8"};}`,
        }),
      );
      this.ribbon.frustumCulled = false;
      this.ribbon.renderOrder = 2;
      this.group.add(this.ribbon);
    }
    if (model) {
      const g = new T.InstancedBufferGeometry();
      for (const k of ["position", "normal", "color", "glow"])
        g.setAttribute(k, model.attributes[k]);
      for (const [k, n] of [
        ["from", 3],
        ["dir", 3],
        ["motion", 4],
      ])
        g.setAttribute(
          k,
          new T.InstancedBufferAttribute(
            new Float32Array(NEAR * n),
            n,
          ).setUsage(T.DynamicDrawUsage),
        );
      g.instanceCount = 0;
      this.solid = new T.Mesh(
        g,
        new T.ShaderMaterial({
          uniforms: { ...uniforms, scale: { value: size } },
          transparent: true,
          vertexShader: `attribute vec3 from;attribute vec3 dir;attribute vec4 motion;attribute vec3 color;attribute float glow;
 uniform float scale,close;varying vec3 c;varying vec3 n;varying vec3 w;varying float g;varying float age;varying vec3 u;${MOVE}
 void main(){
 vec3 p=travel(from,dir,along(motion));
 vec3 up=normalize(p),f=normalize(travel(from,dir,along(motion)+.001)-p);
 f=normalize(f-up*dot(f,up));vec3 r=cross(f,up);
 float k=scale*pixel*distance(cameraPosition,p)*close;
 w=p+k*(r*position.x+f*position.y+up*(position.z+.12));
 n=r*normal.x+f*normal.y+up*normal.z;u=up;c=color;g=glow;age=fresh(motion);
 gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
          fragmentShader: `uniform vec3 sun;uniform float daynight,shown;varying vec3 c;varying vec3 n;varying vec3 w;varying vec3 u;varying float g;varying float age;
 void main(){
 vec3 N=normalize(n),V=normalize(cameraPosition-w);
 float day=mix(1.,smoothstep(-.12,.2,dot(u,sun)),daynight);
 vec3 L=normalize(mix(normalize(u+cross(u,vec3(0.,1.,0.))*.6),sun,daynight*day));
 float key=max(dot(N,L),0.),fill=.5+.5*dot(N,u);
 vec3 lit=c*(vec3(1.,.96,.88)*key*mix(.35,.95,day)+vec3(.42,.52,.68)*fill*mix(.75,.6,day)+.08);
 lit+=vec3(.45,.7,1.)*pow(1.-max(dot(N,V),0.),3.)*.35;
 gl_FragColor=vec4(min(lit,.96)+clamp(c*g,0.,1.)*.9,clamp(shown*(.35+.65*age),0.,1.));}`,
        }),
      );
      this.solid.frustumCulled = false;
      this.solid.renderOrder = 4;
      this.group.add(this.solid);
    }
  }
  ribbonGeometry(n) {
    const g = new T.InstancedBufferGeometry();
    g.setAttribute("position", strip.at);
    g.setIndex(strip.index);
    for (const [k, size] of [
      ["from", 3],
      ["dir", 3],
      ["motion", 4],
    ])
      g.setAttribute(
        k,
        new T.InstancedBufferAttribute(new Float32Array(n * size), size),
      );
    g.instanceCount = n;
    return g;
  }
  // coast: seconds to keep moving after a fix. life: seconds until it fades out.
  set(items, coast = 0, life = 0) {
    this.items = items;
    const n = items.length,
      position = new Float32Array(n * 3),
      dir = new Float32Array(n * 3),
      motion = new Float32Array(n * 4);
    items.forEach((it, i) => {
      const { lat, lon, heading = 0, alt = 0, speed = 0, time = epoch } = it;
      it.pos = vec(lat, lon, 1.0012 + alt);
      const h = heading * D,
        north = vec(lat + 90, lon),
        east = new V(Math.cos(lon * D), 0, -Math.sin(lon * D));
      it.dir = north
        .multiplyScalar(Math.cos(h))
        .addScaledVector(east, Math.sin(h));
      it.motion = [speed / 6371000, (time - epoch) / 1000, coast, life];
      it.pos.toArray(position, i * 3);
      it.dir.toArray(dir, i * 3);
      motion.set(it.motion, i * 4);
    });
    this.points.geometry.dispose();
    const g = (this.points.geometry = new T.BufferGeometry());
    g.setAttribute("position", new T.BufferAttribute(position, 3));
    g.setAttribute("dir", new T.BufferAttribute(dir, 3));
    g.setAttribute("motion", new T.BufferAttribute(motion, 4));
    if (this.ribbon) {
      this.ribbon.geometry.dispose();
      const r = (this.ribbon.geometry = this.ribbonGeometry(n));
      r.attributes.from.array.set(position);
      r.attributes.dir.array.set(dir);
      r.attributes.motion.array.set(motion);
    }
    this.gathered = 0;
  }
  // Only what is around the middle of the view gets a full 3D model.
  gather(reserved) {
    this.gathered = performance.now();
    const middle = vec(view.lat, view.lon),
      reach = Math.cos(Math.min(1.1, 2.6 / view.zoom)),
      max = slow() ? 350 : NEAR;
    let list = [];
    for (const it of this.items) {
      const c = it.pos.dot(middle) / it.pos.length();
      if (c > reach) list.push([c, it]);
    }
    // Keep the tracked object first. In dense areas, leave a point for the
    // rest until the camera is close enough for separate silhouettes.
    const priority = view.tracked;
    list.sort((a, b) =>
      a[1] === priority ? -1 : b[1] === priority ? 1 : b[0] - a[0],
    );
    const visible = [];
    for (const pair of list) {
      const xy = project(where(pair[1]));
      if (!xy) continue;
      const [x, y] = xy;
      const r = this.solid.material.uniforms.scale.value * 0.58;
      if (
        pair[1] !== priority &&
        reserved.some(
          ([cx, cy, cr]) => (x - cx) ** 2 + (y - cy) ** 2 < (r + cr) ** 2,
        )
      )
        continue;
      reserved.push([x, y, r]);
      visible.push(pair);
      if (visible.length === max) break;
    }
    list = visible;
    this.models = list.map((pair) => pair[1]);
    const { from, dir, motion } = this.solid.geometry.attributes;
    list.forEach(([, it], i) => {
      it.pos.toArray(from.array, i * 3);
      it.dir.toArray(dir.array, i * 3);
      motion.array.set(it.motion, i * 4);
    });
    for (const a of [from, dir, motion]) a.needsUpdate = true;
    this.solid.geometry.instanceCount = list.length;
  }
  update(on, dt, reserved, redraw) {
    this.shown.value += (on - this.shown.value) * (1 - Math.exp(-dt * 5));
    this.group.visible = this.shown.value > 0.01;
    if (!this.group.visible) return;
    // Thousands of lights at once need to be small and calm.
    const calm = T.MathUtils.smoothstep(view.zoom, 0.9, 3),
      crowd = this.items.length > 1500 || this.trail?.wake ? 1 : 0;
    this.uniforms.size.value =
      this.dot *
      (0.8 + 0.2 * Math.min(4, view.zoom)) *
      (1 - 0.42 * crowd * (1 - calm));
    this.uniforms.power.value = 1 - 0.36 * crowd * (1 - calm);
    if (!this.solid) return;
    this.close.value = T.MathUtils.smoothstep(view.zoom, 1.7, 2.8);
    this.solid.visible = this.close.value > 0.01;
    this.solid.material.uniforms.scale.value =
      this.size * (0.44 + 0.56 * T.MathUtils.smoothstep(view.zoom, 3, 14));
    if (this.solid.visible && redraw) this.gather(reserved);
  }
  pick(x, y, reach) {
    let best = reach,
      found;
    if (this.shown.value > 0.5)
      for (const it of this.items) {
        const s = project(where(it));
        const d = s && Math.hypot(s[0] - x, s[1] - y);
        if (s && d < best) [best, found] = [d, it];
      }
    return found && { item: found, distance: best };
  }
}
export function where(it) {
  const [rate, fix, coast] = it.motion,
    a = rate * Math.max(0, Math.min(coast, clock.value - fix));
  return it.pos
    .clone()
    .multiplyScalar(Math.cos(a))
    .addScaledVector(it.dir, Math.sin(a) * it.pos.length());
}
const lineMaterial = (color, opacity) =>
  new T.ShaderMaterial({
    uniforms: { tint: colour(color), opacity: { value: opacity } },
    transparent: true,
    depthWrite: false,
    vertexShader: `void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform vec3 tint;uniform float opacity;void main(){gl_FragColor=vec4(tint,opacity);}`,
  });
// Lines: arrays of flat [lon, lat, ...]. Long spans are split to follow the globe.
export function lineLayer(lines, color, opacity, r = 1.0008) {
  const out = [];
  for (const l of lines) {
    let prev;
    for (let i = 0; i < l.length; i += 2) {
      const next = vec(l[i + 1], l[i]);
      if (prev) {
        const steps = Math.max(1, Math.ceil(prev.angleTo(next) / (1.2 * D)));
        let a = prev;
        for (let k = 1; k <= steps; k++) {
          const b = prev
            .clone()
            .lerp(next, k / steps)
            .normalize();
          out.push(a.x * r, a.y * r, a.z * r, b.x * r, b.y * r, b.z * r);
          a = b;
        }
      }
      prev = next;
    }
  }
  const o = new T.LineSegments(
    new T.BufferGeometry().setAttribute(
      "position",
      new T.Float32BufferAttribute(out, 3),
    ),
    lineMaterial(color, opacity),
  );
  o.visible = false;
  o.renderOrder = 1;
  scene.add(o);
  return o;
}
// Flight arc between two [lat, lon] points, with a pulse running along it.
export function arc(a, b, color) {
  const from = vec(...a),
    to = vec(...b),
    angle = from.angleTo(to),
    n = 160,
    at = [],
    t = [];
  for (let i = 0; i <= n; i++) {
    const k = i / n,
      p = from
        .clone()
        .multiplyScalar(Math.sin((1 - k) * angle))
        .addScaledVector(to, Math.sin(k * angle))
        .normalize()
        .multiplyScalar(1.0025);
    at.push(p.x, p.y, p.z);
    t.push(k);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(at, 3));
  g.setAttribute("t", new T.Float32BufferAttribute(t, 1));
  const o = new T.Line(
    g,
    new T.ShaderMaterial({
      uniforms: { tint: colour(color), time: U.time },
      transparent: true,
      depthWrite: false,
      vertexShader: `attribute float t;varying float k;void main(){k=t;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform vec3 tint;uniform float time;varying float k;
 void main(){float p=fract(clamp(k,0.,1.)*3.-time*.35);gl_FragColor=vec4(mix(tint,vec3(1.),p*p*p),.35+.65*p*p*p);}`,
    }),
  );
  o.renderOrder = 2;
  scene.add(o);
  return o;
}
