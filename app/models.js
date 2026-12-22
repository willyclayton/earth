// Low-poly models built in code. Forward is +y, up is +z, length is about 1.
import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

function part(
  g,
  color,
  { at = [0, 0, 0], turn = [0, 0, 0], scale = [1, 1, 1], glow = 0 } = {},
) {
  g = g.index ? g.toNonIndexed() : g;
  g.deleteAttribute("uv");
  g.applyMatrix4(
    new T.Matrix4().compose(
      new T.Vector3(...at),
      new T.Quaternion().setFromEuler(new T.Euler(...turn)),
      new T.Vector3(...scale),
    ),
  );
  g.computeVertexNormals();
  const n = g.attributes.position.count,
    c = new T.Color().setStyle(color, T.LinearSRGBColorSpace);
  g.setAttribute(
    "color",
    new T.BufferAttribute(
      new Float32Array(n * 3).map((_, i) => [c.r, c.g, c.b][i % 3]),
      3,
    ),
  );
  g.setAttribute(
    "glow",
    new T.BufferAttribute(new Float32Array(n).fill(glow), 1),
  );
  return g;
}
const box = (w, l, h, color, o) => part(new T.BoxGeometry(w, l, h), color, o);
const tube = (r1, r2, l, color, o, n = 10) =>
  part(new T.CylinderGeometry(r1, r2, l, n), color, o);
const ball = (r, color, o, n = 10) =>
  part(new T.SphereGeometry(r, n, Math.ceil(n * 0.7)), color, o);
// Flat outline in x/y pushed up by h.
const slab = (points, h, color, o) =>
  part(
    new T.ExtrudeGeometry(new T.Shape(points.map((p) => new T.Vector2(...p))), {
      depth: h,
      bevelEnabled: false,
    }),
    color,
    o,
  );
const mirror = (points) => points.map(([x, y]) => [-x, y]).reverse();
const both = (points, h, color, o) => [
  slab(points, h, color, o),
  slab(mirror(points), h, color, o),
];

const wing = [
    [0.03, 0.12],
    [0.47, -0.13],
    [0.47, -0.19],
    [0.03, -0.09],
  ],
  tail = [
    [0.01, -0.36],
    [0.17, -0.45],
    [0.17, -0.49],
    [0.01, -0.46],
  ];
export const plane = () =>
  mergeGeometries([
    part(new T.CapsuleGeometry(0.05, 0.72, 6, 12), "#f4f8fb", {}),
    tube(0.05, 0.016, 0.2, "#dfe8ee", {
      at: [0, -0.41, 0.008],
      turn: [0, 0, 0],
    }),
    ball(0.034, "#1a2b3a", { at: [0, 0.375, 0.022], scale: [1, 1.1, 0.75] }),
    ...both(wing, 0.012, "#cfdbe4", { at: [0, 0, -0.022] }),
    ...both(tail, 0.01, "#cfdbe4", { at: [0, 0, 0.01] }),
    // Fin: outline in y/z.
    slab(
      [
        [-0.33, 0.02],
        [-0.45, 0.19],
        [-0.5, 0.19],
        [-0.47, 0.02],
      ],
      0.012,
      "#3dffa0",
      {
        at: [-0.006, 0, 0],
        turn: [Math.PI / 2, Math.PI / 2, 0, "XYZ"],
        glow: 0.6,
      },
    ),
    ...[-1, 1].flatMap((s) => [
      tube(0.026, 0.02, 0.12, "#8fa3b3", { at: [s * 0.17, 0.05, -0.045] }),
      slab(
        [
          [0.462, -0.12],
          [0.478, -0.12],
          [0.478, -0.2],
          [0.462, -0.2],
        ]
          .map(([x, y]) => [s * x, y])
          .sort(() => (s < 0 ? -1 : 1)),
        0.05,
        "#3dffa0",
        { at: [0, 0, -0.02], glow: 0.6 },
      ),
    ]),
  ]);
const crates = [
  "#ff6b4a",
  "#35c3ff",
  "#ffd24a",
  "#f2f5f7",
  "#2f7dff",
  "#ff8a3d",
];
export const ship = () => {
  const hull = [
    [-0.075, -0.48],
    [0.075, -0.48],
    [0.085, -0.4],
    [0.085, 0.28],
    [0.05, 0.42],
    [0, 0.5],
    [-0.05, 0.42],
    [-0.085, 0.28],
    [-0.085, -0.4],
  ];
  const parts = [
    slab(hull, 0.05, "#b3392f", {}),
    slab(hull, 0.035, "#16283c", { at: [0, 0, 0.05] }),
    box(0.14, 0.08, 0.17, "#f5f8fa", { at: [0, -0.4, 0.17] }),
    box(0.17, 0.03, 0.025, "#7fe6ff", { at: [0, -0.355, 0.235], glow: 0.9 }),
    tube(0.018, 0.022, 0.09, "#ff6b4a", {
      at: [0, -0.445, 0.27],
      turn: [Math.PI / 2, 0, 0],
    }),
  ];
  for (let row = 0; row < 7; row++)
    for (let col = 0; col < 3; col++) {
      const high = 1 + ((row * 5 + col * 3) % 3);
      parts.push(
        box(0.044, 0.08, 0.036 * high, crates[(row * 2 + col * 3) % 6], {
          at: [(col - 1) * 0.049, -0.28 + row * 0.092, 0.085 + 0.018 * high],
        }),
      );
    }
  return mergeGeometries(parts);
};
export const train = () => {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const y = 0.34 - i * 0.34;
    parts.push(
      box(0.11, 0.31, 0.1, "#f3f6f9", { at: [0, y, 0.085] }),
      box(0.09, 0.3, 0.025, "#d3dde5", { at: [0, y, 0.145] }),
      box(0.114, 0.27, 0.032, "#ffd98a", { at: [0, y, 0.105], glow: 0.9 }),
      box(0.114, 0.31, 0.018, "#ff4f9a", { at: [0, y, 0.05], glow: 0.5 }),
      box(0.08, 0.24, 0.035, "#26323f", { at: [0, y, 0.02] }),
    );
  }
  parts.push(
    ball(0.055, "#f3f6f9", { at: [0, 0.49, 0.07], scale: [1, 1.7, 0.95] }),
    ball(0.045, "#142534", { at: [0, 0.505, 0.095], scale: [1, 1.3, 0.7] }),
    ball(0.014, "#ffffff", { at: [0.03, 0.572, 0.05], glow: 1 }),
    ball(0.014, "#ffffff", { at: [-0.03, 0.572, 0.05], glow: 1 }),
  );
  return mergeGeometries(parts);
};
export const satellite = () => {
  const parts = [
    box(0.17, 0.2, 0.17, "#e7b65a"),
    tube(0.012, 0.012, 0.9, "#c9d3dc", { turn: [0, 0, Math.PI / 2] }),
    part(new T.ConeGeometry(0.1, 0.07, 14, 1, true), "#f4f7fa", {
      at: [0, 0.16, 0],
      turn: [Math.PI, 0, 0],
    }),
    ball(0.02, "#c9b6ff", { at: [0, 0.2, 0], glow: 1 }),
  ];
  for (const s of [-1, 1])
    for (let i = 0; i < 3; i++)
      parts.push(
        box(0.115, 0.2, 0.012, "#2b56c8", {
          at: [s * (0.17 + i * 0.125), 0, 0],
          glow: 0.25,
        }),
        box(0.105, 0.004, 0.016, "#a9c4ff", {
          at: [s * (0.17 + i * 0.125), 0, 0],
          glow: 0.4,
        }),
      );
  return mergeGeometries(parts);
};
export const station = () => {
  const parts = [
    box(1, 0.02, 0.02, "#d4dde5"),
    tube(0.035, 0.035, 0.42, "#f2f5f8"),
    tube(0.03, 0.03, 0.2, "#e3eaef", {
      at: [0, 0.1, 0],
      turn: [0, 0, Math.PI / 2],
    }),
    ball(0.04, "#f2f5f8", { at: [0, 0.22, 0] }),
  ];
  for (const s of [-1, 1])
    for (const x of [0.3, 0.44])
      for (const y of [-1, 1])
        parts.push(
          box(0.09, 0.24, 0.008, "#d69a45", {
            at: [s * x, y * 0.14, 0],
            glow: 0.25,
          }),
        );
  return mergeGeometries(parts);
};

// Extra props for the layer tiles.
export const cloud = () =>
  mergeGeometries(
    [
      [-0.28, 0, 0.16],
      [-0.08, 0.1, 0.24],
      [0.17, 0.05, 0.2],
      [0.33, -0.02, 0.13],
      [0.02, -0.03, 0.2],
    ].map(([x, z, r]) =>
      ball(r, "#f4f8fc", { at: [x, 0, z], scale: [1, 0.85, 0.85] }, 18),
    ),
  );
export const tower = () =>
  mergeGeometries([
    tube(
      0.06,
      0.1,
      0.55,
      "#dfe7ee",
      { at: [0, 0, -0.1], turn: [Math.PI / 2, 0, 0] },
      16,
    ),
    tube(
      0.2,
      0.12,
      0.16,
      "#7fe6ff",
      { at: [0, 0, 0.24], turn: [Math.PI / 2, 0, 0], glow: 0.7 },
      16,
    ),
    tube(
      0.17,
      0.21,
      0.05,
      "#f4f8fb",
      { at: [0, 0, 0.345], turn: [Math.PI / 2, 0, 0] },
      16,
    ),
    ball(0.028, "#ff5b5b", { at: [0, 0, 0.42], glow: 1 }),
    box(0.62, 0.24, 0.1, "#b9c6d1", { at: [0.05, 0, -0.34] }),
    box(0.63, 0.245, 0.03, "#ffe9b0", { at: [0.05, 0, -0.33], glow: 0.7 }),
  ]);
export const crane = () => {
  const parts = [
    box(0.07, 0.07, 0.62, "#ff6b4a", { at: [-0.14, 0, -0.08] }),
    box(0.07, 0.07, 0.62, "#ff6b4a", { at: [0.12, 0, -0.08] }),
    box(0.95, 0.07, 0.06, "#ff8a5c", { at: [0.1, 0, 0.24] }),
    box(0.06, 0.06, 0.24, "#ff6b4a", { at: [0, 0, 0.36] }),
    box(0.01, 0.01, 0.2, "#f2f5f8", { at: [0.4, 0, 0.12] }),
    box(0.24, 0.13, 0.11, "#35c3ff", { at: [0.4, 0, -0.02], glow: 0.15 }),
  ];
  for (let i = 0; i < 3; i++)
    parts.push(
      box(0.24, 0.13, 0.11, crates[i * 2 + (i % 2)], {
        at: [
          0.4 - (i % 2) * 0.03,
          0,
          -0.34 + (i % 2) * 0.115 + (i === 2 ? 0.0 : 0),
        ],
      }),
    );
  return mergeGeometries(parts);
};
export const track = () => {
  const parts = [];
  for (let i = 0; i < 9; i++)
    parts.push(
      box(0.44, 0.055, 0.03, "#8a5f48", { at: [0, -0.52 + i * 0.13, -0.03] }),
    );
  for (const s of [-1, 1])
    parts.push(
      box(0.03, 1.15, 0.05, "#e9f0f6", { at: [s * 0.14, 0, 0.01], glow: 0.35 }),
    );
  return mergeGeometries(parts);
};
export const skyline = () => {
  const parts = [];
  [
    [-0.32, 0.45],
    [-0.15, 0.75],
    [0.03, 0.55],
    [0.2, 0.88],
    [0.36, 0.5],
  ].forEach(([x, h], i) => {
    const y = i % 2 ? 0.05 : -0.05;
    parts.push(
      box(0.15, 0.15, h, ["#2d4763", "#38587a"][i % 2], {
        at: [x, y, h / 2 - 0.42],
      }),
    );
    for (let r = 0; r < h * 9 - 1; r++)
      for (const c of [-0.036, 0.036])
        if ((r * 7 + i * 3 + (c > 0)) % 4)
          parts.push(
            box(0.034, 0.156, 0.04, "#ffca6e", {
              at: [x + c, y, -0.36 + r * 0.1],
              glow: 1,
            }),
          );
  });
  return mergeGeometries(parts);
};
