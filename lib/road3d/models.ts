import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Small models made of coloured blocks. Each faces +x, stands on y = 0, and is in metres. */
function tint(geometry: THREE.BufferGeometry, color: string) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const c = new THREE.Color(color);
  const count = flat.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
  flat.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  flat.deleteAttribute("uv");
  return flat;
}
type Triple = [number, number, number];
const block = (size: Triple, at: Triple, color: string, turn: Triple = [0, 0, 0]) =>
  tint(
    new THREE.BoxGeometry(...size).applyMatrix4(
      new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)).setPosition(...at),
    ),
    color,
  );
const tube = (
  radius: number,
  length: number,
  at: Triple,
  color: string,
  turn: Triple = [0, 0, 0],
  sides = 10,
) =>
  tint(
    new THREE.CylinderGeometry(radius, radius, length, sides).applyMatrix4(
      new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)).setPosition(...at),
    ),
    color,
  );
const ball = (radius: number, at: Triple, color: string, half = false, detail = 10) =>
  tint(
    new THREE.SphereGeometry(
      radius,
      detail,
      detail,
      0,
      Math.PI * 2,
      0,
      half ? Math.PI / 2 : Math.PI,
    ).translate(...at),
    color,
  );
const join = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts)!;
const wheels = (xs: number[], z: number, r = 0.36) =>
  xs.flatMap((x) =>
    [-z, z].map((side) => tube(r, 0.24, [x, r, side], "#1b1d20", [Math.PI / 2, 0, 0], 8)),
  );
const across: Triple = [Math.PI / 2, 0, 0];

/** White parts take the colour of each car. */
export const car = () =>
  join([
    block([4.2, 0.72, 1.75], [0, 0.72, 0], "#ffffff"),
    block([2.3, 0.62, 1.56], [-0.2, 1.36, 0], "#27323c"),
    block([2.0, 0.08, 1.5], [-0.2, 1.7, 0], "#ffffff"),
    ...wheels([-1.35, 1.35], 0.8),
  ]);
export const rickshaw = () =>
  join([
    block([2.5, 0.75, 1.25], [0, 0.75, 0], "#2f9b57"),
    block([1.7, 0.75, 1.2], [-0.25, 1.45, 0], "#23303a"),
    block([2.1, 0.12, 1.32], [-0.2, 1.88, 0], "#f1c232"),
    ...wheels([-0.8], 0.55, 0.28),
    tube(0.28, 0.2, [1.05, 0.28, 0], "#1b1d20", across, 8),
  ]);
/** Painted like a W-11, with a crown over the windscreen. */
export const minibus = () =>
  join([
    block([7.4, 1.5, 2.3], [0, 1.2, 0], "#ffc01f"),
    block([7.1, 0.85, 2.32], [0, 2.3, 0], "#1d2f38"),
    block([7.4, 0.25, 2.3], [0, 2.85, 0], "#ffc01f"),
    block([7.42, 0.32, 2.34], [0, 1.4, 0], "#e6237b"),
    block([7.44, 0.16, 2.36], [0, 0.95, 0], "#17a59f"),
    block([1.5, 0.7, 2.5], [2.95, 3.3, 0], "#e6237b"),
    block([1.3, 0.4, 1.3], [2.95, 3.82, 0], "#e6237b"),
    block([1.56, 0.14, 2.56], [2.95, 3.02, 0], "#fff4dc"),
    block([0.1, 0.34, 0.34], [3.72, 3.5, 0], "#fff4dc", [Math.PI / 4, 0, 0]),
    ...wheels([-2.3, 2.4], 1.02, 0.46),
  ]);
/** Head and tail lamps for all three, drawn only after dark. */
export const lamps = (length: number, z: number, y = 0.75) =>
  join([
    ...[-z, z].map((side) => block([0.1, 0.24, 0.36], [length / 2 + 0.03, y, side], "#fff3cf")),
    ...[-z, z].map((side) => block([0.1, 0.2, 0.36], [-length / 2 - 0.03, y, side], "#ff3423")),
  ]);
export const redBus = () =>
  join([
    block([11.6, 1.5, 2.55], [0, 1.15, 0], "#d2352b"),
    block([11.3, 1.05, 2.57], [0, 2.4, 0], "#22303b"),
    block([11.6, 0.35, 2.55], [0, 3.08, 0], "#f2f2ee"),
    ...wheels([-3.6, 3.7], 1.15, 0.5),
  ]);
export const barrier = () =>
  join([
    block([2.6, 0.35, 0.62], [0, 0.17, 0], "#d9d5cb"),
    block([2.6, 0.55, 0.28], [0, 0.6, 0], "#e6e2d9"),
    block([0.62, 0.3, 0.3], [-0.8, 0.66, 0], "#d6402f"),
    block([0.62, 0.3, 0.3], [0.55, 0.66, 0], "#d6402f"),
  ]);
export const cone = () =>
  join([
    block([0.6, 0.06, 0.6], [0, 0.03, 0], "#2b2b2b"),
    tint(new THREE.ConeGeometry(0.25, 0.85, 8).translate(0, 0.48, 0), "#f0641e"),
    tube(0.17, 0.14, [0, 0.52, 0], "#ffffff", [0, 0, 0], 8),
  ]);
export const board = () =>
  join([
    ...[-2.2, 2.2].map((z) => block([0.12, 3.2, 0.12], [0, 1.6, z], "#6d6f73")),
    block([0.14, 1.5, 5.4], [0, 2.7, 0], "#c62f28"),
    block([0.18, 0.34, 4.4], [0, 2.7, 0], "#ffffff"),
  ]);
export const spoil = () => tint(new THREE.IcosahedronGeometry(1, 1).scale(3.1, 1.7, 2.1), "#94794f");
export const looseTube = () =>
  join([
    tint(
      new THREE.CylinderGeometry(1.22, 1.22, 11, 18, 1, true).rotateZ(Math.PI / 2).translate(0, 1.22, 0),
      "#2f7fa8",
    ),
    tint(
      new THREE.CylinderGeometry(1.1, 1.1, 11, 18, 1, true)
        .rotateZ(Math.PI / 2)
        .scale(1, 1, -1)
        .translate(0, 1.22, 0),
      "#3a4650",
    ),
  ]);
export const worker = () =>
  join([
    block([0.3, 0.85, 0.36], [0, 0.42, 0], "#2c3a55"),
    block([0.34, 0.66, 0.5], [0, 1.18, 0], "#ff7a1a"),
    block([0.36, 0.1, 0.52], [0, 1.18, 0], "#f3f05a"),
    ball(0.15, [0, 1.65, 0], "#8d6245", false, 6),
    ball(0.19, [0, 1.7, 0], "#f6d327", true, 8),
  ]);
export const digger = {
  body: () =>
    join([
      ...[-1.15, 1.15].map((z) => block([4.1, 0.9, 0.62], [0, 0.45, z], "#26282b")),
      block([2.2, 0.4, 1.8], [0, 0.85, 0], "#3a3d41"),
    ]),
  cab: () =>
    join([
      block([3.4, 1.15, 2.5], [-0.35, 1.75, 0], "#eeb111"),
      block([1.4, 1.35, 1.1], [0.65, 2.55, 0.65], "#22303a"),
      block([1.5, 0.12, 1.2], [0.65, 3.28, 0.65], "#eeb111"),
      block([4.4, 0.5, 0.45], [3.05, 3.65, -0.25], "#eeb111", [0, 0, 0.62]),
      block([3.5, 0.4, 0.38], [5.75, 3.45, -0.25], "#eeb111", [0, 0, -1.05]),
      block([1.1, 0.95, 1.15], [6.55, 1.75, -0.25], "#5d5a52", [0, 0, 0.3]),
    ]),
};
export const crane = {
  body: () =>
    join([
      block([9.5, 1.1, 2.6], [0, 1.25, 0], "#d98a12"),
      block([1.7, 1.5, 2.5], [4.6, 2.1, 0], "#22303a"),
      ...wheels([-3.6, -2.2, 1.6, 3.2], 1.15, 0.6),
    ]),
  cab: () =>
    join([
      block([3.4, 1.4, 2.2], [-1.6, 2.6, 0], "#eeb111"),
      block([17, 0.7, 0.7], [6, 8.2, 0], "#eeb111", [0, 0, 0.78]),
      tube(0.05, 9.5, [12, 9.3, 0], "#24262a"),
      block([0.5, 0.6, 0.5], [12, 4.5, 0], "#c62f28"),
    ]),
};
export const station = () =>
  join([
    block([46, 0.95, 4.2], [0, 0.48, 0], "#c8c4bb"),
    ...[-20, -10, 0, 10, 20].map((x) => block([0.35, 3.4, 0.35], [x, 2.6, 0], "#7d8790")),
    block([47, 0.3, 5.4], [0, 4.4, 0], "#d2352b"),
    block([47, 0.18, 4.6], [0, 4.65, 0], "#f4f4f0"),
    ...[-15, -5, 5, 15].map((x) => block([8, 1.5, 0.08], [x, 1.9, 1.95], "#a9c9d6")),
  ]);
export const tree = () =>
  join([
    tube(0.22, 2.4, [0, 1.2, 0], "#6b4f35", [0, 0, 0], 5),
    tint(new THREE.IcosahedronGeometry(1.9, 0).scale(1, 0.85, 1).translate(0, 3.5, 0), "#ffffff"),
    tint(new THREE.IcosahedronGeometry(1.25, 0).translate(0.7, 4.6, 0.3), "#f0f0f0"),
  ]);
export const lampPost = () =>
  join([
    tube(0.09, 9, [0, 4.5, 0], "#7a828a", [0, 0, 0], 5),
    block([0.12, 0.12, 2.4], [0, 9, 1.1], "#7a828a"),
  ]);
export const lampHead = () => block([0.35, 0.14, 0.9], [0, 8.9, 2.2], "#ffe2ab");
export const mosque = () =>
  join([
    block([16, 7, 16], [0, 3.5, 0], "#efe9da"),
    block([16.6, 0.6, 16.6], [0, 7.2, 0], "#dcd3bd"),
    tube(4.4, 1.6, [0, 8.2, 0], "#efe9da", [0, 0, 0], 16),
    ball(4.6, [0, 8.8, 0], "#3f9b7d", true, 16),
    tube(0.12, 2, [0, 14.2, 0], "#d9b346", [0, 0, 0], 5),
    ...[-7.4, 7.4].flatMap((x) => [
      tube(0.85, 17, [x, 8.5, 7.4], "#f3eee1", [0, 0, 0], 8),
      tube(1.2, 0.5, [x, 14, 7.4], "#dcd3bd", [0, 0, 0], 8),
      ball(1, [x, 17, 7.4], "#3f9b7d", true, 8),
    ]),
    block([0.2, 4, 3], [8.05, 2, 0], "#6d5136"),
  ]);
export const globe = () => {
  const ring = (turn: Triple) =>
    tint(
      new THREE.TorusGeometry(3.05, 0.07, 5, 28).applyMatrix4(
        new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)).setPosition(0, 5.4, 0),
      ),
      "#e8e2cf",
    );
  return join([
    tube(4, 0.8, [0, 0.4, 0], "#c9c2b2", [0, 0, 0], 20),
    tube(1.1, 1.8, [0, 1.6, 0], "#b5ad9b", [0, 0, 0], 12),
    ball(3, [0, 5.4, 0], "#4b8fb8", false, 20),
    ring([Math.PI / 2, 0, 0]),
    ...[0, 1, 2, 3].map((i) => ring([0, (i * Math.PI) / 4, 0])),
  ]);
};
