import * as T from "three";
import { scene, vec, V, D, project, pixelRatio } from "./world";

const clock = { value: 0 },
  epoch = Date.now(),
  ratio = { value: 1 };
export const tickClock = () => {
  clock.value = (Date.now() - epoch) / 1000;
  ratio.value = pixelRatio();
};
const SHAPES = {
  plane: `float a=max(abs(p.x)-.07,abs(p.y)-.42);
 a=min(a,max(abs(p.x)-.43,abs(p.y-.02+abs(p.x)*.55)-.075));
 a=min(a,max(abs(p.x)-.18,abs(p.y+.34+abs(p.x)*.4)-.045));`,
  ship: `float a=max(abs(p.x)-min(.17,(.46-p.y)*.5),abs(p.y)-.44);`,
  train: `float a=length(max(abs(p)-vec2(.10,.30),0.))-.10;`,
  satellite: `float a=min(max(abs(p.x)-.1,abs(p.y)-.14),max(abs(abs(p.x)-.29)-.14,abs(p.y)-.09));`,
  dot: `float a=length(p)-.32;`,
  storm: `float a=min(length(p)-.13,abs(length(p)-.32)-.055);`,
};
// Items: {lat, lon, alt (earth radii), heading (deg), speed (m/s), time (ms), ...details}
export class Markers {
  constructor(shape, color, size) {
    this.size = size;
    this.items = [];
    this.points = new T.Points(
      new T.BufferGeometry(),
      new T.ShaderMaterial({
        uniforms: {
          now: clock,
          ratio,
          size: { value: size },
          tint: {
            value: new T.Color().setStyle(color, T.LinearSRGBColorSpace),
          },
        },
        transparent: true,
        depthWrite: false,
        vertexShader: `attribute vec3 dir;attribute vec3 motion;
 uniform float now,size,ratio;varying vec2 spin;
 void main(){
 // motion: angular speed, fix time, longest honest extrapolation.
 float t=clamp(now-motion.y,0.,motion.z);
 float r=length(position);
 vec3 p=position*cos(motion.x*t)+dir*r*sin(motion.x*t);
 vec4 a=projectionMatrix*modelViewMatrix*vec4(p,1.);
 vec4 b=projectionMatrix*modelViewMatrix*vec4(p+dir*.004,1.);
 vec2 s=(b.xy/b.w-a.xy/a.w)*vec2(projectionMatrix[1][1]/projectionMatrix[0][0],1.);
 spin=length(s)>0.?normalize(s):vec2(0.,1.);
 gl_Position=a;gl_PointSize=size*ratio;}`,
        fragmentShader: `uniform vec3 tint;uniform float size,ratio;varying vec2 spin;
 void main(){
 vec2 q=vec2(gl_PointCoord.x-.5,.5-gl_PointCoord.y);
 vec2 p=vec2(q.x*spin.y-q.y*spin.x,dot(q,spin));
 ${SHAPES[shape]}
 float w=1./(size*ratio);
 float fill=1.-smoothstep(-w,w,a),edge=1.-smoothstep(0.,w*2.5,a);
 if(edge<.02)discard;
 gl_FragColor=vec4(mix(vec3(.01,.03,.06),tint,fill),edge);}`,
      }),
    );
    this.points.frustumCulled = false;
    this.points.visible = false;
    scene.add(this.points);
  }
  set(items, coast = 0) {
    this.items = items;
    const n = items.length,
      position = new Float32Array(n * 3),
      dir = new Float32Array(n * 3),
      motion = new Float32Array(n * 3);
    items.forEach((it, i) => {
      const { lat, lon, heading = 0, alt = 0, speed = 0, time = epoch } = it;
      it.pos = vec(lat, lon, 1.0015 + alt);
      const h = heading * D,
        north = vec(lat + 90, lon),
        east = new V(Math.cos(lon * D), 0, -Math.sin(lon * D));
      it.dir = north
        .multiplyScalar(Math.cos(h))
        .addScaledVector(east, Math.sin(h));
      it.rate = speed / 6371000;
      it.fix = (time - epoch) / 1000;
      it.coast = coast;
      it.pos.toArray(position, i * 3);
      it.dir.toArray(dir, i * 3);
      motion.set([it.rate, it.fix, coast], i * 3);
    });
    const g = this.points.geometry;
    for (const [k, a] of Object.entries({ position, dir, motion })) {
      const old = g.getAttribute(k);
      if (old && old.array.length === a.length) {
        old.array.set(a);
        old.needsUpdate = true;
      } else {
        // A different length needs a new GPU buffer.
        if (k === "position") g.dispose();
        g.setAttribute(k, new T.BufferAttribute(a, 3));
      }
    }
  }
  pick(x, y, reach) {
    let best = reach,
      found;
    if (this.points.visible)
      for (const it of this.items) {
        const s = project(where(it));
        const d = s && Math.hypot(s[0] - x, s[1] - y);
        if (s && d < best) [best, found] = [d, it];
      }
    return found && { item: found, distance: best };
  }
}
export function where(it) {
  const t = Math.max(0, Math.min(it.coast, clock.value - it.fix)),
    a = it.rate * t;
  return it.pos
    .clone()
    .multiplyScalar(Math.cos(a))
    .addScaledVector(it.dir, Math.sin(a) * it.pos.length());
}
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
    new T.LineBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
    }),
  );
  o.visible = false;
  o.renderOrder = -1;
  scene.add(o);
  return o;
}
export function greatCircle(a, b) {
  const from = vec(...a),
    to = vec(...b),
    angle = from.angleTo(to),
    n = Math.max(2, Math.ceil(angle / (1.5 * D)));
  return Array.from({ length: n + 1 }, (_, i) =>
    from
      .clone()
      .multiplyScalar(Math.sin((1 - i / n) * angle))
      .addScaledVector(to, Math.sin((i / n) * angle))
      .normalize()
      .multiplyScalar(1.002),
  );
}
