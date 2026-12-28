// Rebuild public/map/corridor.json, the ground for the University Road 3D view.
// Buildings, streets and parks: OpenFreeMap / OpenStreetMap vector tiles. Bridges: OpenStreetMap through
// the Overpass API. All ODbL. Run with: node --experimental-strip-types scripts/corridor.mjs [--cached]
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import fs from "node:fs/promises";
import { eastbound, westbound } from "../data/corridor-geometry.ts";
import { fromMetres, locate, pointAt, toMetres } from "../lib/geo.ts";

const cache = ".karachi-cache",
  cached = process.argv.includes("--cached"),
  STEP = 10,
  REACH = 420,
  END = 15300,
  KERB = 19;
await fs.mkdir(cache, { recursive: true });
async function get(name, load) {
  const file = cache + "/" + name;
  try {
    return await fs.readFile(file);
  } catch {
    if (cached) throw new Error("Missing cached file " + name);
    const response = await load();
    if (!response.ok) throw new Error(name + " " + response.status);
    const bytes = Buffer.from(await response.arrayBuffer());
    await fs.writeFile(file, bytes);
    return bytes;
  }
}

// The road's middle line and half the distance between its two sides, every 10 m from Numaish.
// The mapped lines weave at junctions, so both are smoothed.
const raw = [];
for (let s = 0; s <= END; s += STEP) {
  const e = pointAt(eastbound, s);
  const { away, along } = locate(e, westbound);
  const [ex, ez] = toMetres(e),
    [wx, wz] = toMetres(pointAt(westbound, along));
  raw.push([(ex + wx) / 2, (ez + wz) / 2, away / 2]);
}
const smooth = (i, k, reach) => {
  let sum = 0,
    weight = 0;
  for (let j = -reach; j <= reach; j++) {
    const row = raw[Math.max(0, Math.min(raw.length - 1, i + j))];
    const w = Math.exp((-3 * j * j) / (reach * reach));
    sum += row[k] * w;
    weight += w;
  }
  return sum / weight;
};
const round = (n) => Math.round(n * 10) / 10;
const middle = raw.map((_, i) => [
  round(smooth(i, 0, 6)),
  round(smooth(i, 1, 6)),
  round(Math.max(10.6, Math.min(14.5, smooth(i, 2, 14)))),
]);
const line = middle.map(([x, z]) => fromMetres(x, z));

const N = 2 ** 14;
const tileX = (lng) => Math.floor(((lng + 180) / 360) * N);
const tileY = (lat) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * N);
const tiles = new Set();
for (const [lng, lat] of line)
  for (const dx of [-0.0045, 0, 0.0045])
    for (const dy of [-0.004, 0, 0.004]) tiles.add(tileX(lng + dx) + "-" + tileY(lat + dy));
const source = cached
  ? ""
  : (await (await fetch("https://tiles.openfreemap.org/planet")).json()).tiles[0];

const flat = (ring) => ring.flatMap((p) => toMetres(p).map((n) => Math.round(n * 10)));
const buildings = [],
  streets = [],
  green = [],
  mosques = new Map();
const width = { trunk: 11, primary: 11, secondary: 9, tertiary: 8, minor: 6, service: 4 };
for (const tile of [...tiles].sort()) {
  const [x, y] = tile.split("-").map(Number);
  const url = source.replace("{z}", 14).replace("{x}", x).replace("{y}", y);
  const { layers } = new VectorTile(new PbfReader(await get("z14-" + tile + ".pbf", () => fetch(url))));
  const each = (name, visit) => {
    const layer = layers[name];
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const feature = layer.feature(i);
      for (const part of feature.loadGeometry()) {
        const px = part[0];
        const inside = px.x >= 0 && px.y >= 0 && px.x < layer.extent && px.y < layer.extent;
        const points = part.map((p) => [
          ((x + p.x / layer.extent) / N) * 360 - 180,
          (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + p.y / layer.extent)) / N))) * 180) / Math.PI,
        ]);
        visit(feature.properties, points, inside);
      }
    }
  };
  each("building", (p, ring, inside) => {
    // A building that crosses a tile edge is in both tiles. Keep it where its first corner is.
    if (!inside) return;
    const near = Math.min(...ring.map((q) => locate(q, line).away));
    if (near > REACH || near < 17) return;
    buildings.push([Math.round(p.render_height || 5), ...flat(ring.slice(0, -1))]);
  });
  each("transportation", (p, path) => {
    if (!width[p.class] || p.brunnel) return;
    const away = path.map((q) => locate(q, line).away);
    // University Road itself is drawn from its middle line.
    if (Math.min(...away) > REACH || Math.max(...away) < 24) return;
    // Side streets stop at the kerb, or they would cross the works.
    let run = [];
    path.forEach((q, i) => {
      const before = away[i - 1] - KERB,
        here = away[i] - KERB;
      if (i && before * here < 0) {
        const t = before / (before - here),
          a = path[i - 1];
        run.push([a[0] + (q[0] - a[0]) * t, a[1] + (q[1] - a[1]) * t]);
      }
      if (here >= 0) run.push(q);
      if ((here < 0 || i === path.length - 1) && run.length > 1)
        streets.push([width[p.class], ...flat(run)]);
      if (here < 0) run = [];
    });
  });
  each("poi", (p, [q], inside) => {
    if (!inside || p.class !== "place_of_worship") return;
    const name = p["name:en"] ?? p.name ?? "";
    if (!/masjid|mosque|مسجد/i.test(name)) return;
    const { away } = locate(q, line);
    if (away > 26 && away < 260) mosques.set(name.toLowerCase().replace(/\W/g, ""), flat([q]));
  });
  for (const layer of ["landuse", "landcover", "park"])
    each(layer, (p, ring) => {
      if (!["park", "grass", "wood", "pitch", "playground", "garden"].includes(p.class)) return;
      if (ring.length < 4 || Math.min(...ring.map((q) => locate(q, line).away)) > REACH) return;
      green.push(flat(ring.slice(0, -1)));
    });
}

const box = "(24.870,67.034,24.943,67.164)";
const query =
  '[out:json][timeout:50];(way["highway"]["bridge"]["highway"!~"steps"]' + box + ";);out tags geom;";
const found = JSON.parse(
  await get("bridges.json", () =>
    fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: { "User-Agent": "map-build-script" },
      body: new URLSearchParams({ data: query }),
    }),
  ),
).elements;
const key = (p) => p.lat + "," + p.lon;
const ends = {};
for (const { geometry: g } of found)
  for (const p of [g[0], g.at(-1)]) ends[key(p)] = (ends[key(p)] ?? 0) + 1;
const bridges = found.flatMap(({ tags, geometry }) => {
  const path = geometry.map((p) => [p.lon, p.lat]);
  const spots = path.map((p) => locate(p, line));
  if (Math.min(...spots.map((s) => s.away)) > 60) return [];
  // The two University Road flyovers follow the middle line, so the model raises the road there.
  if (Math.max(...spots.map((s) => s.away)) < 24 && tags.highway === "primary") return [];
  const name = tags["name:en"] ?? tags.name ?? "";
  return [
    {
      kind: tags.highway === "footway" ? "foot" : "road",
      name: /uturn|u-turn/i.test(name) ? name : name.replace("Hasan", "Hassan"),
      lanes: +(tags.lanes ?? (tags.highway === "primary_link" ? 1 : 2)),
      // Whether each end comes down to the ground, or runs on into another bridge.
      down: [ends[key(geometry[0])] === 1, ends[key(geometry.at(-1))] === 1],
      path: flat(path),
    },
  ];
});
await fs.writeFile(
  "public/map/corridor.json",
  JSON.stringify({
    step: STEP,
    middle: middle.flat(),
    buildings,
    streets,
    green,
    mosques: [...mosques.values()],
    bridges,
  }),
);
console.log(
  Object.entries({ middle, buildings, streets, green, bridges }).map(([k, v]) => k + " " + v.length),
);
