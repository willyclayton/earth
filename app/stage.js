// Small live 3D scenes: one per layer in the dock, and one in the details card.
import * as T from "three";
import * as models from "./models";

const LIGHT = `
 vec3 N=normalize(n);if(!gl_FrontFacing)N=-N;
 float key=max(dot(N,normalize(vec3(.5,.6,.9))),0.),rim=pow(1.-abs(dot(N,normalize(eye))),2.5);`;
const solid = (transparent = false) =>
  new T.ShaderMaterial({
    uniforms: { on: { value: 1 }, alpha: { value: 1 } },
    transparent,
    vertexShader: `attribute vec3 color;attribute float glow;varying vec3 c;varying vec3 n;varying vec3 eye;varying float g;
 void main(){vec4 w=modelMatrix*vec4(position,1.);c=color;g=glow;n=mat3(modelMatrix)*normal;eye=cameraPosition-w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: `uniform float on,alpha;varying vec3 c;varying vec3 n;varying vec3 eye;varying float g;
 void main(){${LIGHT}
 vec3 col=c*(.38+.75*key)+vec3(.4,.65,1.)*rim*.3+c*g*.8;
 float l=dot(col,vec3(.3,.6,.1));
 gl_FragColor=vec4(mix(vec3(l)*vec3(.62,.69,.8),col,on),alpha);}`,
  });
const ball = (fragment) =>
  new T.Mesh(
    new T.SphereGeometry(0.46, 40, 28),
    new T.ShaderMaterial({
      uniforms: { on: { value: 1 }, time: { value: 0 } },
      vertexShader: `varying vec3 n;varying vec3 p;varying vec3 eye;void main(){vec4 w=modelMatrix*vec4(position,1.);n=mat3(modelMatrix)*normal;p=position;eye=cameraPosition-w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
      fragmentShader: `uniform float on,time;varying vec3 n;varying vec3 p;varying vec3 eye;
 void main(){${LIGHT}
 vec3 col;${fragment}
 float l=dot(col,vec3(.3,.6,.1));gl_FragColor=vec4(mix(vec3(l)*vec3(.62,.69,.8),col,on),1.);}`,
    }),
  );
const mesh = (g) => new T.Mesh(g, solid());
const streak = (color, w, l, h) => {
  const g = new T.BoxGeometry(w, l, h).toNonIndexed(),
    n = g.attributes.position.count,
    c = new T.Color().setStyle(color, T.LinearSRGBColorSpace);
  g.setAttribute(
    "color",
    new T.Float32BufferAttribute(
      Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]),
      3,
    ),
  );
  g.setAttribute(
    "glow",
    new T.Float32BufferAttribute(new Array(n).fill(0.7), 1),
  );
  return new T.Mesh(g, solid(true));
};
const wrap = (x, a) => ((((x + a) % (2 * a)) + 2 * a) % (2 * a)) - a;

// Each scene returns [objects, animate(t)].
const scenes = {
  planes() {
    const p = mesh(models.plane()),
      lines = [
        [-0.5, 0.2],
        [0.42, -0.1],
        [0.55, 0.3],
        [-0.3, -0.25],
      ].map(([x, z]) => {
        const s = streak("#5dffb0", 0.008, 0.3, 0.008);
        s.position.set(x, 0, z);
        return s;
      });
    return [
      [p, ...lines],
      (t) => {
        p.rotation.set(Math.sin(t * 0.9) * 0.08, Math.sin(t * 0.7) * 0.32, 0);
        p.position.z = Math.sin(t * 1.3) * 0.03;
        lines.forEach(
          (s, i) => (s.position.y = wrap(i * 0.7 - t * (1.6 + i * 0.3), 1)),
        );
      },
    ];
  },
  ships() {
    const p = mesh(models.ship()),
      g = new T.PlaneGeometry(1.5, 1.5, 26, 26),
      water = new T.Mesh(
        g,
        new T.ShaderMaterial({
          uniforms: { on: { value: 1 }, time: { value: 0 } },
          transparent: true,
          vertexShader: `uniform float time;varying vec2 q;varying float h;void main(){q=position.xy;
 h=sin(q.y*9.+time*3.)*.5+sin(q.x*7.+q.y*4.+time*2.)*.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(q,h*.018,1.);}`,
          fragmentShader: `uniform float on;varying vec2 q;varying float h;void main(){
 vec3 c=mix(vec3(.03,.22,.42),vec3(.2,.72,.95),smoothstep(-.7,1.,h));
 float wake=smoothstep(.05,0.,abs(abs(q.x)-.1-max(0.,.3-q.y)*.22))*step(q.y,.45);
 c+=wake*.5;float l=dot(c,vec3(.3,.6,.1));
 gl_FragColor=vec4(mix(vec3(l)*vec3(.62,.69,.8),c,on),(1.-smoothstep(.42,.7,length(q)))*.9);}`,
        }),
      );
    return [
      [water, p],
      (t) => {
        p.rotation.set(Math.sin(t * 1.6) * 0.045, Math.sin(t * 1.1) * 0.06, 0);
        p.position.z = Math.sin(t * 1.6) * 0.012 - 0.02;
      },
    ];
  },
  trains() {
    const p = mesh(models.train()),
      r = mesh(models.track());
    r.scale.set(0.62, 1.15, 1);
    r.position.z = -0.03;
    return [
      [r, p],
      (t) => {
        r.position.y = -((t * 0.9) % 0.1495);
        p.position.z = Math.abs(Math.sin(t * 9)) * 0.004;
      },
    ];
  },
  satellites() {
    const p = mesh(models.satellite());
    return [
      [p],
      (t) => p.rotation.set(0.5 + Math.sin(t * 0.5) * 0.25, t * 0.55, 0.35),
    ];
  },
  station() {
    const p = mesh(models.station());
    return [
      [p],
      (t) => p.rotation.set(0.35 + Math.sin(t * 0.4) * 0.2, 0.2, t * 0.3),
    ];
  },
  temperature() {
    const p =
      ball(`float w=.5+.5*sin(p.z*5.+sin(p.x*5.+time)*.9+time*.6);w=mix(w,1.-abs(p.z)*2.1,.6);
 col=mix(vec3(.2,.3,.95),vec3(.2,.8,.95),smoothstep(.0,.3,w));col=mix(col,vec3(1.,.85,.3),smoothstep(.35,.6,w));col=mix(col,vec3(1.,.25,.15),smoothstep(.65,.95,w));
 col*=.55+.6*key;col+=rim*.25;`);
    return [[p], (t) => (p.rotation.z = t * 0.25)];
  },
  precipitation() {
    const p = mesh(models.cloud()),
      rain = Array.from({ length: 14 }, (_, i) => {
        const s = streak("#4aa3ff", 0.014, 0.014, 0.13);
        s.position.set(
          -0.32 + ((i * 0.37) % 0.66),
          ((i * 0.13) % 0.3) - 0.15,
          0,
        );
        return s;
      });
    p.scale.setScalar(0.85);
    p.position.z = 0.2;
    return [
      [p, ...rain],
      (t) =>
        rain.forEach((s, i) => {
          const k = (t * 1.3 + i * 0.29) % 1;
          s.position.z = 0.08 - k * 0.6;
          s.material.uniforms.alpha.value = Math.sin(k * Math.PI);
        }),
    ];
  },
  wind() {
    const ribbons = [0, 1, 2, 3].map((i) => {
      const pts = Array.from({ length: 24 }, (_, k) => {
        const x = -0.65 + (k / 23) * 1.3;
        return new T.Vector3(
          x,
          Math.sin(x * 4 + i) * 0.1 + (i - 1.5) * 0.06,
          (i - 1.5) * 0.21 + Math.sin(x * 5 + i * 1.7) * 0.07,
        );
      });
      return new T.Mesh(
        new T.TubeGeometry(new T.CatmullRomCurve3(pts), 70, 0.022, 8),
        new T.ShaderMaterial({
          uniforms: {
            on: { value: 1 },
            time: { value: 0 },
            seed: { value: i * 0.31 },
          },
          transparent: true,
          vertexShader: `varying vec2 q;void main(){q=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
          fragmentShader: `uniform float on,time,seed;varying vec2 q;void main(){
 float k=fract(q.x-time*.55-seed);float a=smoothstep(.25,1.,k)*smoothstep(0.,.12,q.x)*smoothstep(1.,.88,q.x);
 vec3 c=mix(vec3(.3,.75,1.),vec3(.9,1.,1.),k);gl_FragColor=vec4(mix(vec3(.5,.56,.65),c,on),a);}`,
        }),
      );
    });
    return [ribbons, () => {}];
  },
  clouds() {
    const a = mesh(models.cloud()),
      b = mesh(models.cloud());
    b.scale.setScalar(0.55);
    return [
      [a, b],
      (t) => {
        a.position.set(
          Math.sin(t * 0.5) * 0.06,
          0,
          Math.sin(t * 0.8) * 0.02 - 0.06,
        );
        b.position.set(0.22 - Math.sin(t * 0.4) * 0.12, -0.35, 0.28);
      },
    ];
  },
  airports() {
    const p = mesh(models.tower()),
      beam = streak("#ffe39a", 0.02, 0.5, 0.012);
    beam.geometry.translate(0, 0.3, 0);
    beam.position.z = 0.42;
    beam.material.uniforms.alpha.value = 0.55;
    return [[p, beam], (t) => (beam.rotation.z = t * 1.8)];
  },
  ports() {
    const p = mesh(models.crane());
    p.position.x = -0.12;
    return [[p], (t) => (p.rotation.z = Math.sin(t * 0.5) * 0.28)];
  },
  rail() {
    const p = mesh(models.track());
    return [[p], (t) => (p.position.y = -((t * 0.35) % 0.13))];
  },
  city() {
    const p = mesh(models.skyline());
    return [[p], (t) => (p.rotation.z = Math.sin(t * 0.45) * 0.4)];
  },
  daynight() {
    const p =
      ball(`vec3 s=vec3(cos(time*.7),-.35,sin(time*.7)*.2);float d=smoothstep(-.12,.2,dot(N,normalize(s)));
 vec3 land=mix(vec3(.05,.3,.62),vec3(.25,.6,.35),smoothstep(.05,.2,sin(p.x*9.+1.)*sin(p.z*8.)+.3*sin(p.y*14.)));
 col=mix(vec3(.02,.04,.1)+vec3(1.,.7,.3)*step(.93,sin(p.x*47.)*sin(p.z*41.+p.y*30.)),land*1.25,d);col+=rim*vec3(.2,.45,1.)*.7;`);
    return [[p], (t) => (p.rotation.z = t * 0.15)];
  },
};
const ANGLE = {
  planes: [0.85, 0.75, 0.75],
  trains: [0.95, 0.95, 0.6],
  ships: [1.0, 0.7, 0.62],
  rail: [0.0, -1.15, 0.75],
  city: [0.3, -1.3, 0.45],
  airports: [0.4, -1.3, 0.35],
  ports: [0.35, -1.3, 0.3],
  clouds: [0, -1.4, 0.15],
  precipitation: [0, -1.4, 0.15],
  wind: [0, -1.4, 0.2],
  satellites: [0.2, -1.35, 0.4],
  station: [0.2, -1.1, 0.8],
};

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new T.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
    });
    this.renderer.setScissorTest(true);
    this.items = [];
  }
  // rect(): {x, y, w, h} inside the canvas, or null to skip it.
  add(kind, rect) {
    const scene = new T.Scene(),
      camera = new T.PerspectiveCamera(30, 1, 0.1, 10),
      [objects, animate] = scenes[kind]();
    scene.add(...objects);
    camera.up.set(0, 0, 1);
    camera.position
      .set(...(ANGLE[kind] || [0, -1.4, 0.35]))
      .setLength(kind === "station" ? 2.3 : 2.15);
    camera.lookAt(0, 0, 0);
    const item = {
      scene,
      camera,
      objects,
      animate,
      rect,
      level: 0,
      on: true,
      t: Math.random() * 9,
    };
    this.items.push(item);
    return item;
  }
  resize(w, h) {
    this.w = w;
    this.h = h;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h);
  }
  render(dt, still) {
    for (const i of this.items) {
      const r = i.rect();
      if (!r) continue;
      i.level += (+i.on - i.level) * (1 - Math.exp(-dt * 7));
      if (!still) i.t += dt * (0.12 + 0.88 * i.level + (i.hover ? 0.8 : 0));
      i.animate(i.t);
      for (const o of i.objects) {
        const u = o.material.uniforms;
        u.on.value = i.level;
        if (u.time) u.time.value = i.t;
      }
      i.camera.aspect = r.w / r.h;
      i.camera.updateProjectionMatrix();
      this.renderer.setViewport(r.x, this.h - r.y - r.h, r.w, r.h);
      this.renderer.setScissor(r.x, this.h - r.y - r.h, r.w, r.h);
      this.renderer.render(i.scene, i.camera);
    }
  }
}
