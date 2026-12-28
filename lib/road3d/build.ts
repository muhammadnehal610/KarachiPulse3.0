import * as THREE from "three";
import { corridorEnd, works } from "@/data/corridor";
import {
  flyovers,
  gaps,
  pipe,
  segments,
  stateAt,
  stations,
  steps,
  structures,
  type Surface,
  type Track,
} from "@/data/road-stages";
import * as models from "./models";
import { random, textures } from "./paint";
import { Path, Road, smoothstep, sweep, type Ground, type Profile, type Spot } from "./path";

/** Half the width of three traffic lanes. */
const HALF = 5.25;
const DEEP = -5;
export type Side = "east" | "west";
/** +1 for the side towards Safoora, which is left of the middle line, and -1 for the other. */
const sign = (side: Side) => (side === "east" ? 1 : -1);

/** Height of University Road where it runs over its two older flyovers. */
export function lift(s: number, side: Side) {
  let y = 0;
  for (const { span, sides } of flyovers)
    if (sides.includes(side))
      y = Math.max(
        y,
        6.5 *
          smoothstep(span[0] - 70, span[0] + 60, s) *
          (1 - smoothstep(span[1] - 60, span[1] + 70, s)),
      );
  return y;
}
/** The trench moves out from under the flyover ramp before NIPA. */
const swing = (s: number) => 10.8 * smoothstep(7120, 7215, s);

export function buildRoad(ground: Ground) {
  const road = new Road(ground);
  const root = new THREE.Group();
  const paint = textures();
  const night: { material: THREE.MeshLambertMaterial; full: number }[] = [];
  const dark = new THREE.Group();
  const covers: THREE.MeshLambertMaterial[] = [];
  const layers: { group: THREE.Group; active: boolean[] }[] = [];
  const spinners: { part: THREE.Object3D; base: number; phase: number }[] = [];
  root.add(dark);

  // `level` lifts flat layers apart in the depth buffer, so they do not flicker from far away.
  const surface = (map: THREE.Texture | null, level: number, color = "#ffffff") =>
    new THREE.MeshLambertMaterial({
      map,
      color,
      polygonOffset: true,
      polygonOffsetFactor: -level,
      polygonOffsetUnits: -level * 4,
    });
  const mats = {
    fresh: surface(paint.fresh, 4),
    worn: surface(paint.worn, 4),
    pair: surface(paint.pair, 4),
    soil: surface(paint.soil, 3, "#d9d3cb"),
    bus: surface(paint.bus, 4),
    paving: surface(paint.paving, 3),
    concrete: surface(null, 5, "#c3bfb4"),
    slab: surface(null, 4, "#aaa79f"),
    drain: surface(null, 6, "#2b2a28"),
    grass: surface(null, 3, "#75854f"),
    deck: new THREE.MeshLambertMaterial({ color: "#b9b5aa" }),
    wall: new THREE.MeshLambertMaterial({ color: "#7d6748", side: THREE.DoubleSide }),
    big: new THREE.MeshLambertMaterial({ color: "#2f86b5" }),
    small: new THREE.MeshLambertMaterial({ color: "#35a58c" }),
    solid: new THREE.MeshLambertMaterial({ vertexColors: true }),
  };
  const mesh = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    into: THREE.Object3D,
    cast = false,
  ) => {
    const m = new THREE.Mesh(geometry, material);
    m.receiveShadow = true;
    m.castShadow = cast;
    into.add(m);
    return m;
  };
  /** A flat strip on one side, between two offsets from that side's centre. Positive is towards the kerb. */
  const strip = (side: Side, inner: number, outer: number, y = 0.06): Profile => {
    const k = sign(side);
    return (s) => {
      const g = road.gap(s),
        h = y + lift(s, side);
      const ends: [number, number][] = [
        [k * (g + inner), h],
        [k * (g + outer), h],
      ];
      return k > 0 ? ends.reverse() : ends;
    };
  };
  const median =
    (half: (g: number) => number, y: number): Profile =>
    (s) => {
      const w = half(road.gap(s));
      return [
        [w, y],
        [-w, y],
      ];
    };
  const box =
    (left: number, right: number, top: (s: number) => number, thick: number): Profile =>
    (s) => {
      const y = top(s);
      return [
        [left, y],
        [right, y],
        [right, y - thick],
        [left, y - thick],
        [left, y],
      ];
    };
  const spot: Spot = { x: 0, z: 0, tx: 1, tz: 0 };
  /** Stand something at a place on a line, turned `turn` radians to its left. */
  const pose = (path: Path, s: number, left: number, y = 0, turn = 0, scale = 1) => {
    path.at(s, left, spot);
    return new THREE.Matrix4()
      .makeRotationY(Math.atan2(-spot.tz, spot.tx) + turn)
      .scale(new THREE.Vector3(scale, scale, scale))
      .setPosition(spot.x, y, spot.z);
  };
  const many = (
    geometry: THREE.BufferGeometry,
    at: THREE.Matrix4[],
    into: THREE.Object3D,
    material: THREE.Material = mats.solid,
    colors?: THREE.Color[],
  ) => {
    if (!at.length) return;
    const m = new THREE.InstancedMesh(geometry, material, at.length);
    at.forEach((matrix, i) => {
      m.setMatrixAt(i, matrix);
      if (colors) m.setColorAt(i, colors[i]);
    });
    m.castShadow = m.receiveShadow = true;
    into.add(m);
    return m;
  };
  const every = (from: number, to: number, gap: number, each: (s: number, i: number) => void) => {
    for (let s = from, i = 0; s <= to; s += gap, i++) each(s, i);
  };
  const layer = (active: boolean[]) => {
    const group = new THREE.Group();
    layers.push({ group, active });
    root.add(group);
    return group;
  };
  const seen = <T>(over: [string, T][], value: T) => steps.map((_, i) => stateAt(over, i) === value);
  const kinds = {
    barrier: models.barrier(),
    cone: models.cone(),
    board: models.board(),
    spoil: models.spoil(),
    tube: models.looseTube(),
    worker: models.worker(),
    diggerBody: models.digger.body(),
    diggerCab: models.digger.cab(),
    craneBody: models.crane.body(),
    craneCab: models.crane.cab(),
  };
  const machine = (kind: "digger" | "crane", at: THREE.Matrix4, into: THREE.Object3D, turn: number) => {
    const whole = new THREE.Group();
    whole.applyMatrix4(at);
    mesh(kinds[`${kind}Body`], mats.solid, whole, true);
    const part = mesh(kinds[`${kind}Cab`], mats.solid, whole, true);
    part.rotation.y = turn;
    spinners.push({ part, base: turn, phase: spinners.length * 1.7 });
    into.add(whole);
  };

  /* Land, with a slot cut out along the pipe trench */
  const trench: Profile = (s) => {
    const c = road.gap(s) + swing(s);
    return [
      [c + 4.6, -0.05],
      [c + 3.5, DEEP],
      [c - 3.5, DEEP],
      [c - 4.6, -0.05],
    ];
  };
  const land = new THREE.Shape(
    [
      [-70000, -70000],
      [70000, -70000],
      [70000, 70000],
      [-70000, 70000],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
  );
  const rim: THREE.Vector2[] = [],
    far: THREE.Vector2[] = [];
  every(pipe.from, pipe.to, 10, (s) => {
    const edge = trench(s);
    const a = road.at(s, edge[0][0]);
    rim.push(new THREE.Vector2(a.x, -a.z));
    const b = road.at(s, edge[3][0]);
    far.unshift(new THREE.Vector2(b.x, -b.z));
  });
  land.holes.push(new THREE.Path([...rim, ...far]));
  const floor = new THREE.ShapeGeometry(land).rotateX(-Math.PI / 2).translate(0, -0.05, 0);
  const flat = floor.attributes.position;
  floor.setAttribute(
    "uv",
    new THREE.Float32BufferAttribute(
      Array.from({ length: flat.count }, (_, i) => [flat.getX(i) / 90, flat.getZ(i) / 90]).flat(),
      2,
    ),
  );
  mesh(floor, new THREE.MeshLambertMaterial({ map: paint.land, color: "#e6e2dc" }), root);

  /* Parks and side streets */
  const shapes = ground.green.map((ring) => {
    const shape = new THREE.Shape();
    for (let i = 0; i < ring.length; i += 2)
      if (i) shape.lineTo(ring[i] / 10, -ring[i + 1] / 10);
      else shape.moveTo(ring[0] / 10, -ring[1] / 10);
    return shape;
  });
  mesh(new THREE.ShapeGeometry(shapes).rotateX(-Math.PI / 2), surface(null, 1, "#7f8f58"), root);
  const lines: number[] = [],
    lineUv: number[] = [],
    lineIndex: number[] = [];
  for (const [wide, ...line] of ground.streets) {
    for (let i = 0; i < line.length; i += 2) {
      const a = Math.max(0, i - 2),
        b = Math.min(line.length - 2, i + 2);
      const dx = line[b] - line[a],
        dz = line[b + 1] - line[a + 1],
        l = Math.hypot(dx, dz) || 1;
      const nx = ((dz / l) * wide) / 2,
        nz = ((-dx / l) * wide) / 2;
      const x = line[i] / 10,
        z = line[i + 1] / 10,
        n = lines.length / 3;
      lines.push(x + nx, 0.02, z + nz, x - nx, 0.02, z - nz);
      lineUv.push((x + nx) / 9, (z + nz) / 9, (x - nx) / 9, (z - nz) / 9);
      if (i) lineIndex.push(n - 2, n - 1, n, n - 1, n + 1, n);
    }
  }
  const streets = new THREE.BufferGeometry();
  streets.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
  streets.setAttribute("uv", new THREE.Float32BufferAttribute(lineUv, 2));
  streets.setIndex(lineIndex);
  streets.computeVertexNormals();
  mesh(streets, surface(paint.street, 2), root);

  /* Buildings */
  const wall = { p: [] as number[], uv: [] as number[], c: [] as number[], n: [] as number[] },
    roof = { p: [] as number[], c: [] as number[] };
  const tones = [
    "#d9cdb5",
    "#cfc3aa",
    "#e4dac5",
    "#c9b99c",
    "#d8d3c8",
    "#c4b7a3",
    "#dcc7a6",
    "#bfc2c0",
  ].map((c) => new THREE.Color(c));
  const dice = random(77);
  for (const [height, ...ring] of ground.buildings) {
    const x0 = ring[0] / 10,
      z0 = ring[1] / 10;
    const { along, left } = road.locate(x0, z0);
    if (along > 7120 && along < pipe.to + 20 && left > 0 && left < road.gap(along) + 19) continue;
    const tone = tones[Math.floor(dice() * tones.length)],
      shift = Math.floor(dice() * 6) / 6;
    const points: THREE.Vector2[] = [];
    let area = 0;
    for (let i = 0; i < ring.length; i += 2) {
      points.push(new THREE.Vector2(ring[i] / 10, ring[i + 1] / 10));
      const j = (i + 2) % ring.length;
      area += ring[i] * ring[j + 1] - ring[j] * ring[i + 1];
    }
    if (area < 0) points.reverse();
    let run = shift;
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length];
      const l = a.distanceTo(b);
      if (l < 0.2) return;
      const nx = (b.y - a.y) / l,
        nz = -(b.x - a.x) / l;
      const u0 = run,
        u1 = run + Math.max(1, Math.round(l / 3.4)) / 6,
        v = Math.max(1, Math.round(height / 3.3)) / 6;
      run = u1 % 1;
      wall.p.push(
        a.x,
        0,
        a.y,
        a.x,
        height,
        a.y,
        b.x,
        height,
        b.y,
        a.x,
        0,
        a.y,
        b.x,
        height,
        b.y,
        b.x,
        0,
        b.y,
      );
      wall.uv.push(u0, 0, u0, v, u1, v, u0, 0, u1, v, u1, 0);
      for (let k = 0; k < 6; k++) {
        wall.n.push(nx, 0, nz);
        wall.c.push(tone.r, tone.g, tone.b);
      }
    });
    for (const t of THREE.ShapeUtils.triangulateShape(points, []))
      for (const k of [t[0], t[2], t[1]]) {
        roof.p.push(points[k].x, height, points[k].y);
        roof.c.push(tone.r * 0.86, tone.g * 0.86, tone.b * 0.86);
      }
  }
  const walls = new THREE.BufferGeometry();
  walls.setAttribute("position", new THREE.Float32BufferAttribute(wall.p, 3));
  walls.setAttribute("normal", new THREE.Float32BufferAttribute(wall.n, 3));
  walls.setAttribute("uv", new THREE.Float32BufferAttribute(wall.uv, 2));
  walls.setAttribute("color", new THREE.Float32BufferAttribute(wall.c, 3));
  const wallMaterial = new THREE.MeshLambertMaterial({
    map: paint.walls,
    vertexColors: true,
    side: THREE.DoubleSide,
    emissive: "#ffffff",
    emissiveMap: paint.lit,
    emissiveIntensity: 0,
  });
  night.push({ material: wallMaterial, full: 0.7 });
  mesh(walls, wallMaterial, root, true);
  const roofs = new THREE.BufferGeometry();
  roofs.setAttribute("position", new THREE.Float32BufferAttribute(roof.p, 3));
  roofs.setAttribute("color", new THREE.Float32BufferAttribute(roof.c, 3));
  roofs.computeVertexNormals();
  mesh(roofs, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), root, true);
  many(
    models.mosque(),
    ground.mosques.map(([x, z]) => {
      const { along, left } = road.locate(x / 10, z / 10);
      road.at(along, 0, spot);
      return new THREE.Matrix4()
        .makeRotationY(Math.atan2(-spot.tz, spot.tx) + (left > 0 ? -1 : 1) * (Math.PI / 2))
        .setPosition(x / 10, 0, z / 10);
    }),
    root,
  );

  /* Trees in the parks and along the footpaths */
  const trees: THREE.Matrix4[] = [],
    leaves: THREE.Color[] = [];
  const plant = (m: THREE.Matrix4) => {
    trees.push(m);
    leaves.push(new THREE.Color().setHSL(0.23 + dice() * 0.08, 0.34, 0.26 + dice() * 0.1));
  };
  for (const ring of ground.green) {
    const xs = ring.filter((_, i) => i % 2 === 0),
      zs = ring.filter((_, i) => i % 2);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const tries = Math.min(70, ((x1 - x0) * (z1 - z0)) / 100 / 260);
    for (let i = 0; i < tries; i++) {
      const x = x0 + dice() * (x1 - x0),
        z = z0 + dice() * (z1 - z0);
      let inside = false;
      for (let a = 0, b = xs.length - 1; a < xs.length; b = a++)
        if (zs[a] > z !== zs[b] > z && x < ((xs[b] - xs[a]) * (z - zs[a])) / (zs[b] - zs[a]) + xs[a])
          inside = !inside;
      const { along, away } = road.locate(x / 10, z / 10);
      if (!inside || away < road.gap(along) + 20) continue;
      const size = 0.8 + dice() * 1.1;
      plant(
        new THREE.Matrix4()
          .makeRotationY(dice() * 6)
          .scale(new THREE.Vector3(size, size, size))
          .setPosition(x / 10, 0, z / 10),
      );
    }
  }
  for (const side of ["east", "west"] as const)
    every(60, corridorEnd - 60, 74, (s) => {
      if (dice() < 0.45 || lift(s, side) > 0 || (side === "east" && s > pipe.from && s < pipe.to + 60))
        return;
      plant(
        pose(road, s + dice() * 20, sign(side) * (road.gap(s) + 9.6), 0, dice() * 6, 0.7 + dice() * 0.5),
      );
    });
  many(models.tree(), trees, root, mats.solid, leaves);

  /* The road itself, one layer for every state each stretch has been in */
  const closedSteps = (east: [string, Surface][]) =>
    steps.map((_, i) => ["dug", "tested", "closed"].includes(stateAt(east, i)));
  for (const g of segments) {
    const [a, b] = [g.span[0], Math.min(g.span[1], corridorEnd)];
    for (const side of ["east", "west"] as const) {
      const k = sign(side),
        over = g[side];
      for (const state of new Set(over.map((o) => o[1]))) {
        const group = layer(seen(over, state));
        const lay = (
          inner: number,
          outer: number,
          m: THREE.Material,
          y = 0.06,
          from = a,
          to = b,
          tile = 12,
        ) => mesh(sweep(road, from, to, strip(side, inner, outer, y), tile), m, group);
        const kerb = () => {
          if (side === "east" && b > pipe.from && a < pipe.to && state !== "new") return;
          lay(HALF, HALF + 0.9, mats.concrete, 0.2);
          lay(HALF + 0.9, HALF + 3.3, mats.paving, 0.18, a, b, 2.4);
        };
        if (state === "old") {
          lay(-HALF, HALF, mats.worn);
          kerb();
        } else if (state === "new") {
          let material = mats.fresh;
          if (side === "east" && g.work === "hassan-nipa") covers.push((material = mats.fresh.clone()));
          lay(-HALF, HALF, material);
          kerb();
        } else if (state === "works") {
          lay(-HALF, 1.7, mats.pair);
          lay(1.7, HALF + 3, mats.soil, 0.04);
          lay(4.1, 4.4, mats.concrete, 0.24);
          lay(4.4, 5.4, mats.drain, 0.07);
          lay(5.4, 5.7, mats.concrete, 0.24);
          const blocks: THREE.Matrix4[] = [],
            cones: THREE.Matrix4[] = [],
            heaps: THREE.Matrix4[] = [];
          every(a + 8, b - 8, 11, (s, i) => {
            const y = lift(s, side),
              d = k * (road.gap(s) + 2.1);
            if (i % 3) cones.push(pose(road, s, d, y));
            else blocks.push(pose(road, s, d, y));
            if (i % 13 === 5 && !y)
              heaps.push(pose(road, s, k * (road.gap(s) + 7.4), 0, dice() * 6, 0.35 + dice() * 0.4));
          });
          many(kinds.barrier, blocks, group);
          many(kinds.cone, cones, group);
          many(kinds.spoil, heaps, group);
          every(a + 260 + (k > 0 ? 0 : 420), b - 100, 1500, (s) => {
            if (!lift(s, side))
              machine("digger", pose(road, s, k * (road.gap(s) + 7.8), 0, 0.2), group, 1.3 * k);
          });
        } else if (state === "closed") lay(-HALF, HALF, mats.worn);
        else if (state === "tested") {
          const soil = mats.soil.clone();
          covers.push(soil);
          mesh(sweep(road, a, b, strip(side, -HALF, HALF + 3, 0.05), 14), soil, group);
          mesh(
            sweep(road, a, b, (s) => [
              [road.gap(s) + 3, 0.05],
              [road.gap(s) + 1.6, 0.42],
              [road.gap(s) - 0.4, 0.42],
              [road.gap(s) - 1.8, 0.05],
            ]),
            soil,
            group,
          );
          machine("digger", pose(road, a + 420, road.gap(a + 420) + 1, 0.4, 0), group, 0.5);
        }
      }
    }
    // The middle strip that will carry the buses.
    for (const state of new Set(g.track.map((o) => o[1])))
      track(a, b, state, layer(seen(g.track, state)));
  }
  function track(a: number, b: number, state: Track, group: THREE.Group) {
    const edge = (m: number) => (g: number) => g - HALF - m;
    if (state === "built") {
      mesh(sweep(road, a, b, median(edge(0), 0.05), 3), mats.paving, group);
      mesh(
        sweep(
          road,
          a,
          b,
          median(() => 3.7, 0.09),
          12,
        ),
        mats.bus,
        group,
      );
      const stops = stations.filter((s) => s >= a && s < b);
      many(
        models.station(),
        stops.flatMap((s) => [pose(road, s, 0, 0.1)]),
        group,
      );
      const buses: THREE.Matrix4[] = [];
      every(a + 200, b, 640, (s, i) =>
        buses.push(pose(road, s, i % 2 ? -1.9 : 1.9, 0.12, i % 2 ? Math.PI : 0)),
      );
      many(models.redBus(), buses, group);
      return;
    }
    mesh(sweep(road, a, b, median(edge(0), 0.03), 14), mats.soil, group);
    const blocks: THREE.Matrix4[] = [];
    every(a + 10, b - 10, 24, (s) => {
      for (const k of [1, -1]) blocks.push(pose(road, s, k * (road.gap(s) - HALF - 0.6), 0));
    });
    many(kinds.barrier, blocks, group);
    if (state === "waiting") {
      const heaps: THREE.Matrix4[] = [];
      every(a + 60, b - 40, 170, (s) =>
        heaps.push(pose(road, s + dice() * 60, dice() * 4 - 2, 0, dice() * 6, 0.4 + dice() * 0.4)),
      );
      many(kinds.spoil, heaps, group);
      return;
    }
    // Concrete bus lanes, part cast.
    every(a + 40, b - 160, 240, (s) => {
      mesh(
        sweep(
          road,
          s,
          s + 130,
          median(() => 3.7, 0.12),
        ),
        mats.slab,
        group,
      );
    });
    every(a + 210, b - 100, 1300, (s, i) =>
      machine(i % 2 ? "crane" : "digger", pose(road, s, 0, 0.1), group, 0.4),
    );
  }

  /* The K-IV water mains */
  const pit = new THREE.Group();
  root.add(pit);
  const hole = sweep(road, pipe.from, pipe.to, trench, 12);
  const deep = hole.attributes.position;
  // Less daylight reaches the bottom.
  hole.setAttribute(
    "color",
    new THREE.Float32BufferAttribute(
      Array.from({ length: deep.count }, (_, i) =>
        Array(3).fill(deep.getY(i) < -1 ? 0.42 : 0.95),
      ).flat(),
      3,
    ),
  );
  mesh(hole, new THREE.MeshLambertMaterial({ map: paint.soil, vertexColors: true }), pit);
  const end = (s: number, into: THREE.Object3D) => {
    const at = trench(s).map(([left, y]) => {
      const p = road.at(s, left);
      return [p.x, y, p.z];
    });
    const face = new THREE.BufferGeometry();
    face.setAttribute("position", new THREE.Float32BufferAttribute(at.flat(), 3));
    face.setIndex([0, 1, 2, 0, 2, 3]);
    face.computeVertexNormals();
    mesh(face, mats.wall, into);
  };
  end(pipe.from, pit);
  end(pipe.to, pit);
  const round =
    (left: number, r: number): Profile =>
    (s) => {
      const c = road.gap(s) + swing(s) + left;
      return Array.from({ length: 19 }, (_, i) => [
        c + r * Math.cos((i / 18) * 2 * Math.PI),
        DEEP + r + r * Math.sin((i / 18) * 2 * Math.PI),
      ]);
    };
  // 96 inches is 2.44 m across and 72 inches is 1.83 m.
  const half = 6.1;
  const big = round(1.6, 1.22);
  const small = round(-1.55, 0.915);
  mesh(sweep(road, pipe.from, gaps.pipe - half, big), mats.big, pit, true);
  mesh(sweep(road, gaps.pipe + half, pipe.to, big), mats.big, pit, true);
  mesh(sweep(road, pipe.from, pipe.to, small), mats.small, pit, true);
  const isPlanned = steps.map((s) => !!s.planned);
  mesh(sweep(road, gaps.pipe - half, gaps.pipe + half, big), mats.big, layer(isPlanned));
  // Joints between lengths of pipe.
  const ring = (r: number, left: number) => {
    const at: THREE.Matrix4[] = [];
    every(pipe.from + 6, pipe.to - 4, 11, (s) => {
      if (Math.abs(s - gaps.pipe) > half)
        at.push(pose(road, s, road.gap(s) + swing(s) + left, DEEP + r));
    });
    many(
      new THREE.CylinderGeometry(r + 0.06, r + 0.06, 0.5, 18).rotateZ(Math.PI / 2),
      at,
      pit,
      mats.deck,
    );
  };
  ring(1.22, 1.6);
  ring(0.915, -1.55);

  const dig = segments.find((g) => g.span[0] === pipe.tested)!;
  const open = layer(seen(dig.east, "dug"));
  // Ground still to be dug beside the K-Electric line: about 100 ft.
  const plug = [gaps.cable - 15, gaps.cable + 15];
  mesh(
    sweep(road, plug[0], plug[1], (s) => {
      const [l, , , r] = trench(s);
      return [
        [l[0], 0.05],
        [r[0], 0.05],
      ];
    }),
    mats.soil,
    open,
  );
  plug.forEach((s) => end(s, open));
  const cable = road.at(gaps.cable, road.gap(gaps.cable));
  const wire = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.16, 26, 8).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: "#ff8a1f" }),
  );
  wire.position.set(cable.x, 0.35, cable.z);
  wire.rotation.y = Math.atan2(-cable.tz, cable.tx);
  open.add(wire);
  const fences: THREE.Matrix4[] = [],
    piles: THREE.Matrix4[] = [],
    loose: THREE.Matrix4[] = [],
    crew: THREE.Matrix4[] = [];
  const edgeOf = (s: number) => road.gap(s) + swing(s);
  every(pipe.tested + 6, pipe.to, 4.2, (s, i) => {
    if (!swing(s)) fences.push(pose(road, s, edgeOf(s) - 5));
    if (i % 5 === 2 && Math.abs(s - gaps.pipe) > 55)
      piles.push(pose(road, s, edgeOf(s) + 7.6, 0, dice() * 0.6, 0.75 + dice() * 0.6));
  });
  for (const s of [gaps.pipe - 40, gaps.pipe - 27, gaps.pipe + 32])
    loose.push(pose(road, s, edgeOf(s) + 7.2, 0));
  for (const base of [pipe.tested + 80, gaps.pipe, gaps.cable - 6, pipe.to - 160])
    for (let i = 0; i < 5; i++)
      crew.push(pose(road, base + dice() * 26 - 13, edgeOf(base) + 5.6 + dice() * 1.4, 0, dice() * 6));
  many(kinds.barrier, fences, open);
  many(kinds.spoil, piles, open);
  many(kinds.tube, loose, open);
  many(kinds.worker, crew, open);
  machine("crane", pose(road, gaps.pipe + 6, edgeOf(gaps.pipe) + 9.5, 0, Math.PI), open, Math.PI * 1.35);
  for (const [s, turn] of [
    [pipe.tested + 90, -1.2],
    [gaps.cable - 26, -0.9],
    [gaps.cable + 40, -2],
    [pipe.to - 200, -1.4],
  ])
    machine("digger", pose(road, s, edgeOf(s) + 8.4), open, turn);
  // While the older half was still open, it had the same trench.
  const first = segments.find((g) => g.span[1] === pipe.tested)!;
  const early = layer(seen(first.east, "dug"));
  for (const s of [first.span[0] + 300, first.span[0] + 900])
    machine("digger", pose(road, s, edgeOf(s) + 8.4), early, -1.2);

  /* Closure at Hassan Square */
  const shut = layer(closedSteps(first.east));
  const start = first.span[0];
  many(
    kinds.barrier,
    [-4.2, -1.4, 1.4, 4.2].map((d) => pose(road, start + 4, road.gap(start) + d, 0, Math.PI / 2)),
    shut,
  );
  many(
    kinds.board,
    [pose(road, start + 8, road.gap(start)), pose(road, 8190, road.gap(8190), 0, Math.PI)],
    shut,
  );
  const guide: THREE.Matrix4[] = [];
  every(start + 14, pipe.tested, 9, (s) => guide.push(pose(road, s, road.gap(s) - HALF - 1.3)));
  many(kinds.barrier, guide, shut);

  /* Decks and legs */
  const legs: THREE.Matrix4[] = [];
  const deck = (
    path: Path,
    from: number,
    to: number,
    left: (s: number) => number,
    wide: number,
    top: (s: number) => number,
    m: THREE.Material,
    into: THREE.Object3D,
    posts = legs,
  ) => {
    const w = wide / 2;
    const offset =
      (p: Profile): Profile =>
      (s) =>
        p(s).map(([l, y]) => [l + left(s), y]);
    mesh(
      sweep(path, from, to, offset(box(w, -w, (s) => top(s) - 0.02, 0.9)), 12, 5),
      mats.deck,
      into,
      true,
    );
    mesh(
      sweep(
        path,
        from,
        to,
        offset((s) => [
          [w - 0.35, top(s) + 0.05],
          [0.35 - w, top(s) + 0.05],
        ]),
        12,
        5,
      ),
      m,
      into,
    );
    for (const l of [w, 0.3 - w])
      mesh(
        sweep(path, from, to, offset(box(l, l - 0.3, (s) => top(s) + 0.85, 0.9)), 12, 5),
        mats.deck,
        into,
        true,
      );
    every(from + 12, to - 6, 24, (s) => {
      const y = top(s);
      if (y < 2.4) return;
      for (const l of [w - 0.7, 0.7 - w])
        posts.push(pose(path, s, left(s) + l).multiply(new THREE.Matrix4().makeScale(1, y - 0.8, 1)));
    });
  };
  const leg = new THREE.BoxGeometry(1.1, 1, 0.9).translate(0, 0.5, 0);
  for (const f of flyovers)
    for (const side of f.sides)
      deck(
        road,
        f.span[0] - 70,
        f.span[1] + 70,
        (s) => sign(side) * road.gap(s),
        11.6,
        (s) => lift(s, side) + 0.02,
        side === "east" ? mats.worn : mats.pair,
        root,
      );
  for (const b of ground.bridges) {
    const points: [number, number][] = [];
    for (let i = 0; i < b.path.length; i += 2) points.push([b.path[i] / 10, b.path[i + 1] / 10]);
    // Some bridges are mapped without their ramps, so add one where the road carries on at ground level.
    const own = points.reduce(
      (sum, p, i) => sum + (i ? Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0),
      0,
    );
    if (b.kind === "road" && own <= 110) {
      const beyond = ([x, z]: number[], [bx, bz]: number[]): [number, number] => {
        const d = Math.hypot(x - bx, z - bz) || 1;
        return [x + ((x - bx) / d) * 70, z + ((z - bz) / d) * 70];
      };
      if (b.down[0]) points.unshift(beyond(points[0], points[1]));
      if (b.down[1]) points.push(beyond(points[points.length - 1], points[points.length - 2]));
    }
    const path = new Path(points),
      l = path.length;
    const turn = b.lanes === 1 && b.kind === "road";
    const { along } = road.locate(points[0][0], points[0][1]);
    const ramp = Math.min(70, l * 0.36);
    const top = (s: number) =>
      b.kind === "foot"
        ? 6
        : 6.2 *
          (b.down[0] ? smoothstep(-4, ramp, s) : 1) *
          (b.down[1] ? 1 - smoothstep(l - ramp, l + 4, s) : 1);
    const isNew = turn && Math.abs(along - 11700) < 200;
    const into = isNew ? layer(steps.map((_, i) => i >= structures[0].opens)) : root;
    const posts: THREE.Matrix4[] = [];
    deck(
      path,
      0,
      l,
      () => 0,
      b.kind === "foot" ? 2.6 : turn ? 5.6 : b.lanes * 3.5 + 1.2,
      top,
      b.kind === "foot" ? mats.concrete : isNew ? mats.slab : mats.pair,
      into,
      isNew ? posts : legs,
    );
    many(leg, posts, into, mats.deck);
  }
  for (const f of structures)
    if (f.at && f.length) {
      const into = layer(steps.map((_, i) => i >= f.opens));
      const [from, to] = [f.at - f.length / 2, Math.min(corridorEnd, f.at + f.length / 2)];
      const posts: THREE.Matrix4[] = [];
      const top = (s: number) =>
        7 * smoothstep(from, from + 130, s) * (1 - smoothstep(to - 130, to, s)) + 0.12;
      deck(road, from, to, () => 0, 9.4, top, mats.fresh, into, posts);
      many(leg, posts, into, mats.deck);
    }
  many(leg, legs, root, mats.deck);

  const globe = works.find((w) => w.id === "globe")!.span[0];
  many(
    models.globe(),
    [pose(road, globe, -(road.gap(globe) + 17))],
    layer(steps.map((_, i) => i >= steps.length - 2)),
  );

  /* Street lights */
  const posts: THREE.Matrix4[] = [],
    pools: THREE.Matrix4[] = [];
  every(30, corridorEnd - 20, 48, (s, i) => {
    const k = i % 2 ? 1 : -1,
      side = k > 0 ? "east" : "west";
    const away = k > 0 && s > pipe.from - 20 && s < pipe.to + 20 ? 0 : road.gap(s) + 6.6;
    if (!away) return;
    const y = lift(s, side);
    posts.push(pose(road, s, k * away, y, k > 0 ? 0 : Math.PI));
    pools.push(pose(road, s, k * (away - 5), y + 0.14));
  });
  many(models.lampPost(), posts, root);
  many(models.lampHead(), posts, dark, new THREE.MeshBasicMaterial({ color: "#ffe3b0" }));
  const glow = document.createElement("canvas");
  glow.width = glow.height = 64;
  const pen = glow.getContext("2d")!;
  const fade = pen.createRadialGradient(32, 32, 2, 32, 32, 32);
  fade.addColorStop(0, "#ffc67a");
  fade.addColorStop(0.35, "#8a6536");
  fade.addColorStop(0.7, "#241a0e");
  fade.addColorStop(1, "#000");
  pen.fillStyle = fade;
  pen.fillRect(0, 0, 64, 64);
  const pool = many(
    new THREE.PlaneGeometry(34, 26).rotateX(-Math.PI / 2),
    pools,
    dark,
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(glow),
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -8,
      polygonOffsetUnits: -30,
    }),
  );
  if (pool) pool.castShadow = pool.receiveShadow = false;
  return { road, root, layers, covers, night, dark, spinners, closed: closedSteps(first.east) };
}
export type Built = ReturnType<typeof buildRoad>;
