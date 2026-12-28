import * as THREE from "three";

/** Contents of public/map/corridor.json. Lengths in metres, footprints in tenths of a metre. */
export type Ground = {
  step: number;
  middle: number[];
  buildings: number[][];
  streets: number[][];
  green: number[][];
  mosques: number[][];
  bridges: {
    kind: "road" | "foot";
    name: string;
    lanes: number;
    down: [boolean, boolean];
    path: number[];
  }[];
};
export type Spot = { x: number; z: number; tx: number; tz: number };

/** A line on the ground, addressed by metres along it and metres to its left. */
export class Path {
  readonly length: number;
  private xs: number[] = [];
  private zs: number[] = [];
  private runs: number[] = [0];
  constructor(points: [number, number][]) {
    points.forEach(([x, z], i) => {
      if (i) this.runs.push(this.runs[i - 1] + Math.hypot(x - this.xs[i - 1], z - this.zs[i - 1]));
      this.xs.push(x);
      this.zs.push(z);
    });
    this.length = this.runs[this.runs.length - 1];
  }
  protected node(s: number): [number, number] {
    let lo = 0,
      hi = this.runs.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.runs[mid] <= s) lo = mid;
      else hi = mid - 1;
    }
    return [lo, (s - this.runs[lo]) / (this.runs[lo + 1] - this.runs[lo] || 1)];
  }
  private direction(i: number): [number, number] {
    const a = Math.max(0, i - 1),
      b = Math.min(this.xs.length - 1, i + 1);
    const dx = this.xs[b] - this.xs[a],
      dz = this.zs[b] - this.zs[a],
      l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  }
  at(s: number, left = 0, out: Spot = { x: 0, z: 0, tx: 1, tz: 0 }): Spot {
    const [i, t] = this.node(s);
    const [ax, az] = this.direction(i),
      [bx, bz] = this.direction(i + 1);
    const k = Math.max(0, Math.min(1, t));
    const tx = ax + (bx - ax) * k,
      tz = az + (bz - az) * k,
      l = Math.hypot(tx, tz) || 1;
    out.tx = tx / l;
    out.tz = tz / l;
    out.x = this.xs[i] + (this.xs[i + 1] - this.xs[i]) * t + out.tz * left;
    out.z = this.zs[i] + (this.zs[i + 1] - this.zs[i]) * t - out.tx * left;
    return out;
  }
  locate(x: number, z: number) {
    let along = 0,
      away = Infinity,
      left = 0;
    for (let i = 1; i < this.xs.length; i++) {
      const ax = this.xs[i - 1],
        az = this.zs[i - 1],
        dx = this.xs[i] - ax,
        dz = this.zs[i] - az,
        l = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l));
      const ox = x - ax - dx * t,
        oz = z - az - dz * t,
        d = Math.hypot(ox, oz);
      if (d < away) {
        away = d;
        along = this.runs[i - 1] + Math.sqrt(l) * t;
        left = ox * dz - oz * dx > 0 ? d : -d;
      }
    }
    return { along, away, left };
  }
}

/** University Road: the middle line, and how far each side sits from it. */
export class Road extends Path {
  private half: number[] = [];
  constructor({ middle }: Ground) {
    const points: [number, number][] = [];
    const half: number[] = [];
    for (let i = 0; i < middle.length; i += 3) {
      points.push([middle[i], middle[i + 1]]);
      half.push(middle[i + 2]);
    }
    super(points);
    this.half = half;
  }
  /** Metres from the middle line to the centre of either side. */
  gap(s: number) {
    const [i, t] = this.node(s);
    const k = Math.max(0, Math.min(1, t));
    return this.half[i] + (this.half[i + 1] - this.half[i]) * k;
  }
}

/** Points across a shape, from left to right: [metres left of the line, height]. */
export type Profile = (s: number) => [number, number][];
/**
 * Sweep a profile along a line. Faces point up when the profile runs left to right, and outwards when a
 * closed profile starts at its top left. `u` runs across each face and `v` counts tiles along the line.
 */
export function sweep(path: Path, from: number, to: number, profile: Profile, tile = 12, step = 10) {
  const position: number[] = [],
    uv: number[] = [],
    index: number[] = [];
  const rows = Math.max(1, Math.ceil((to - from) / step));
  const spot: Spot = { x: 0, z: 0, tx: 1, tz: 0 };
  const across = profile(from).length;
  for (let r = 0; r <= rows; r++) {
    const s = from + ((to - from) * r) / rows;
    const line = profile(s);
    for (let p = 0; p + 1 < across; p++)
      for (let e = 0; e < 2; e++) {
        const [left, y] = line[p + e];
        path.at(s, left, spot);
        position.push(spot.x, y, spot.z);
        uv.push(e, s / tile);
      }
  }
  const wide = (across - 1) * 2;
  for (let r = 0; r < rows; r++)
    for (let p = 0; p < across - 1; p++) {
      const a = r * wide + p * 2;
      index.push(a, a + 1, a + wide, a + 1, a + wide + 1, a + wide);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
