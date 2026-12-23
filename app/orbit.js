import * as T from "three";
import { vec, D } from "./world";
const white = new T.MeshStandardMaterial({
  color: 0xe9efff,
  metalness: 0.25,
  roughness: 0.46,
});
const foil = new T.MeshStandardMaterial({
  color: 0xd3a25b,
  metalness: 0.33,
  roughness: 0.55,
});
const panel = new T.MeshBasicMaterial({ color: 0x20446d });
const seam = new T.MeshBasicMaterial({ color: 0x7ba5de });
const alloy = new T.MeshBasicMaterial({ color: 0x99acbd });
function craft() {
  const model = new T.Group();
  const cube = new T.BoxGeometry();
  function box(x, y, z, w, h, d, material) {
    const part = new T.Mesh(cube, material);
    part.scale.set(w, h, d);
    part.position.set(x, y, z);
    model.add(part);
  }
  box(0, 0, 0, 0.34, 0.29, 0.34, foil);
  box(0, 0.17, 0, 0.28, 0.09, 0.29, white);
  box(0, 0, 0, 0.86, 0.045, 0.05, alloy);
  box(0, -0.22, 0, 0.18, 0.14, 0.22, alloy);
  for (const dir of [-1, 1]) {
    box(dir * 0.19, 0, 0, 0.05, 0.36, 0.3, white);
    box(dir * 0.68, 0, 0, 0.73, 0.356, 0.02, alloy);
    box(dir * 0.68, 0, 0.012, 0.71, 0.335, 0.012, panel);
    box(dir * 0.68, 0, -0.012, 0.71, 0.335, 0.012, panel);
    for (let i = 1; i < 5; i++)
      box(dir * (0.32 + i * 0.144), 0, 0, 0.009, 0.34, 0.042, seam);
    box(dir * 0.68, 0, 0, 0.72, 0.006, 0.042, seam);
  }
  const dish = new T.Mesh(new T.CylinderGeometry(0.23, 0.05, 0.12, 24), white);
  dish.position.set(0, 0.28, 0);
  model.add(dish);
  return model;
}
// A pair of inclined, circular, illustrative orbits in Earth-fixed space.
export function constellation(root, motions) {
  const forward = vec(28, 26),
    right = vec(0, 116);
  for (const [r, angle, tilt, offset, speed] of [
    [1.49, 19, 68, 166, -0.013],
    [1.32, -26, 62, 4, 0.011],
  ]) {
    const a = right.clone().applyAxisAngle(forward, angle * D);
    const b = forward
      .clone()
      .cross(a)
      .applyAxisAngle(a, tilt * D);
    const at = (t) =>
      a
        .clone()
        .multiplyScalar(r * Math.cos(t))
        .addScaledVector(b, r * Math.sin(t));
    const points = Array.from({ length: 256 }, (_, i) =>
      at((i * Math.PI) / 128),
    );
    const line = new T.LineLoop(
      new T.BufferGeometry().setFromPoints(points),
      new T.LineBasicMaterial({
        color: 0xb1dcff,
        transparent: true,
        opacity: 0.27,
        depthWrite: false,
      }),
    );
    root.add(line);
    const o = craft();
    root.add(o);
    motions.push((t) => {
      const p = offset * D + t * speed;
      o.position.copy(at(p));
      o.quaternion.setFromRotationMatrix(
        new T.Matrix4().makeBasis(a, b, b.clone().negate().cross(a)),
      );
      o.rotateX(-1.04);
      o.rotateY(0.32);
      o.scale.setScalar(0.077);
    });
  }
}
