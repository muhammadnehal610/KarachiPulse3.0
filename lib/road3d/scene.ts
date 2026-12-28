import * as THREE from "three";
import { MapControls } from "three/addons/controls/MapControls.js";
import { conditions, corridorEnd, landmarks, spots, workById, works } from "@/data/corridor";
import type { Point } from "@/data/projects";
import {
  contraflow,
  gaps,
  NOW,
  pipe,
  segmentAt,
  segments,
  stateAt,
  steps,
  structures,
  surfaces,
} from "@/data/road-stages";
import { fromMetres, toMetres } from "@/lib/geo";
import { buildRoad, lift, type Built, type Side } from "./build";
import * as models from "./models";
import { random } from "./paint";
import { smoothstep, type Ground, type Spot } from "./path";
import { sun } from "./sun";

export type Light = "live" | "day" | "night";
export type View = { along: number; distance: number; onRoad: boolean };
export type Pin = { id: string; point: Point; label: string };
type Options = {
  /** Called when the view settles somewhere new, a few times a second at most. */
  onView: (view: View) => void;
  onSelect: (work: string) => void;
  onPin: (id: string) => void;
  onPress: (point: Point) => void;
  onTour: (on: boolean) => void;
  still: boolean;
};
type Label = {
  el: HTMLElement;
  at: THREE.Vector3;
  /** Shown while the camera is within these distances of what it looks at. */
  near: number;
  far: number;
  rank: number;
  active: (step: number) => boolean;
};
/** Camera placement: metres along the road, distance, degrees above ground, and degrees turned. */
type Shot = [along: number, distance: number, rise: number, turn: number, left?: number];

const OVERVIEW: Shot = [7900, 14500, 50, 62];
/** Tall screens look along the road, so that all of it fits. */
const UPRIGHT: Shot = [7000, 21500, 66, 6];
const spotAt = (id: string) => workById(id)!.span[0];
/** The most telling view of each entry. */
const shots: Record<string, Shot> = {
  "numaish-jail": [1950, 190, 24, 24],
  globe: [spotAt("globe"), 85, 20, -52],
  "jail-hassan": [3900, 210, 24, 22],
  "hassan-uturn": [spotAt("hassan-uturn") + 10, 150, 27, 32],
  "hassan-nipa": [gaps.pipe - 14, 92, 36, -9, 12],
  "nipa-mosamiyat": [10700, 190, 24, 24],
  "ku-uturn": [spotAt("ku-uturn") - 62, 200, 33, 52],
  "mosamiyat-flyover": [spotAt("mosamiyat-flyover"), 300, 22, 34],
  "mosamiyat-safoora": [14080, 190, 25, 24],
  "safoora-flyover": [spotAt("safoora-flyover") + 20, 320, 22, 34],
};
const lanes = [-3.5, 0, 3.4];

export class RoadScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 1, 20000);
  private controls: MapControls;
  private built: Built;
  private labels: Label[] = [];
  private pinned: Label[] = [];
  private step = NOW;
  private light: Light = "live";
  private visibility = 20;
  private sunlight = new THREE.DirectionalLight("#ffffff", 3);
  private skylight = new THREE.HemisphereLight("#cfe4ff", "#8d8069", 1.4);
  private sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private bands: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private traffic: { body: THREE.InstancedMesh; lamp: THREE.InstancedMesh; ids: number[] }[] = [];
  private cars: { side: Side; offset: number; lane: number }[] = [];
  private times: Record<Side, Float32Array> = { east: new Float32Array(1), west: new Float32Array(1) };
  private clock = 0;
  private last = 0;
  private frame = 0;
  private running = false;
  private dirty = true;
  private flight?: { from: number[]; to: number[]; start: number; time: number; hop: number };
  private touring = false;
  private told = "";
  private toldAt = 0;
  private lit = 0;
  private slow = 0;
  private ratio: number;
  private down?: { x: number; y: number };
  private spot: Spot = { x: 0, z: 0, tx: 1, tz: 0 };
  private observer: ResizeObserver;
  private stop = new AbortController();

  constructor(
    private canvas: HTMLCanvasElement,
    private overlay: HTMLElement,
    ground: Ground,
    private options: Options,
  ) {
    const small = window.matchMedia("(max-width: 720px)").matches;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.ratio = Math.min(window.devicePixelRatio || 1, small ? 1.75 : 2);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.sunlight.castShadow = true;
    this.sunlight.shadow.mapSize.setScalar(small ? 1024 : 2048);
    this.sunlight.shadow.bias = -0.0006;
    this.sunlight.shadow.normalBias = 0.25;
    this.scene.add(this.sunlight, this.sunlight.target, this.skylight);
    this.scene.fog = new THREE.FogExp2("#c9d6e2", 0.00005);
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
        uniforms: {
          top: { value: new THREE.Color() },
          low: { value: new THREE.Color() },
          glow: { value: new THREE.Color() },
          sun: { value: new THREE.Vector3(0, 1, 0) },
        },
        vertexShader:
          "varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: `varying vec3 d; uniform vec3 top, low, glow, sun;
          void main() {
            vec3 n = normalize(d);
            float s = max(dot(n, sun), 0.0);
            vec3 c = mix(low, top, pow(clamp(n.y, 0.0, 1.0), 0.55));
            c += glow * (pow(s, 9.0) * 0.28 + pow(s, 700.0) * 2.0);
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    this.built = buildRoad(ground);
    this.scene.add(this.built.root);
    this.bands = this.makeBands();
    this.makeTraffic(small ? 2.7 : 1.9);
    this.makeLabels();

    this.controls = new MapControls(this.camera, canvas);
    Object.assign(this.controls, {
      enableDamping: !options.still,
      dampingFactor: 0.12,
      minDistance: 16,
      maxDistance: 24000,
      maxPolarAngle: 1.47,
      zoomToCursor: true,
      zoomSpeed: 1.4,
    });
    this.controls.addEventListener("start", () => {
      this.flight = undefined;
      this.tour(false);
    });
    this.controls.addEventListener("change", () => (this.dirty = true));
    const { signal } = this.stop;
    canvas.addEventListener("pointerdown", (e) => (this.down = { x: e.clientX, y: e.clientY }), {
      signal,
    });
    canvas.addEventListener("pointerup", (e) => this.press(e), { signal });
    canvas.addEventListener("pointercancel", () => (this.down = undefined), { signal });
    canvas.addEventListener("keydown", (e) => this.key(e), { signal });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas.parentElement!);
    this.resize();
    this.place(this.shot(OVERVIEW));
    this.setStep(NOW);
    this.setLight("live");
  }

  /* Ways to drive the model from the page */

  setStep(step: number) {
    this.step = step;
    for (const { group, active } of this.built.layers) group.visible = active[step];
    this.colorBands();
    this.times = { east: this.timetable("east"), west: this.timetable("west") };
    this.dirty = true;
  }
  /** Make the ground over the water mains see-through. */
  setPipes(show: boolean) {
    for (const m of this.built.covers) {
      m.transparent = show;
      m.opacity = show ? 0.2 : 1;
      m.depthWrite = !show;
      m.needsUpdate = true;
    }
    this.dirty = true;
  }
  setLight(light: Light) {
    this.light = light;
    this.relight();
  }
  /** Reported visibility in kilometres. */
  setHaze(visibility: number) {
    this.visibility = visibility;
    this.dirty = true;
  }
  setPins(pins: Pin[], pressed?: Point) {
    this.pinned.forEach((l) => l.el.remove());
    const always = { near: 0, far: Infinity, rank: 0, active: () => true };
    this.pinned = pins.map((pin) => {
      const el = this.tag("button", "tag3d mine", pin.label);
      el.addEventListener("click", () => this.options.onPin(pin.id));
      const [x, z] = toMetres(pin.point);
      return { el, at: new THREE.Vector3(x, 4, z), ...always };
    });
    if (pressed) {
      const [x, z] = toMetres(pressed);
      const el = this.tag("span", "tag3d pressed", "Report here");
      this.pinned.push({ el, at: new THREE.Vector3(x, 0.5, z), ...always });
    }
    this.dirty = true;
  }
  fly(id?: string) {
    this.tour(false);
    if (id && shots[id]) this.travel(this.shot(shots[id]));
    else if (this.camera.aspect < 1) this.travel(this.shot(UPRIGHT, false));
    else this.travel(this.shot(OVERVIEW));
  }
  /** Move along the road, keeping the distance and direction of the current view. */
  slide(along: number) {
    this.tour(false);
    this.flight = undefined;
    const now = this.where();
    const distance = Math.min(this.distance(), 900);
    const turn = this.bearing(now.along);
    this.place(this.shot([along, distance, this.rise(), turn], false));
  }
  zoom(by: number) {
    this.tour(false);
    const { target } = this.controls;
    const arm = this.camera.position.clone().sub(target);
    const distance = Math.max(20, Math.min(23500, arm.length() * by));
    this.travel([...target.toArray(), ...target.clone().add(arm.setLength(distance)).toArray()], 450);
  }
  turn(by: number) {
    this.tour(false);
    const { target } = this.controls;
    const arm = this.camera.position
      .clone()
      .sub(target)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), by);
    this.travel([...target.toArray(), ...target.clone().add(arm).toArray()], 450);
  }
  /** Fly along the whole road from the current place. */
  tour(on: boolean) {
    if (on === this.touring) return;
    this.touring = on;
    if (on) {
      const { along } = this.where();
      this.travel(this.shot([along > corridorEnd - 500 ? 100 : along, 260, 24, 14]), 1400);
    }
    this.options.onTour(on);
  }
  run(on: boolean) {
    if (on === this.running) return;
    this.running = on;
    cancelAnimationFrame(this.frame);
    if (on) {
      this.last = 0;
      this.frame = requestAnimationFrame(this.loop);
    }
  }
  dispose() {
    this.run(false);
    this.stop.abort();
    this.observer.disconnect();
    this.controls.dispose();
    this.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      for (const m of [o.material].flat()) {
        for (const key of ["map", "emissiveMap"]) m[key]?.dispose?.();
        m.dispose();
      }
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    this.sunlight.dispose();
    this.renderer.dispose();
    this.overlay.replaceChildren();
  }

  /* Camera */

  private shot([along, distance, rise, turn, left = 0]: Shot, fit = true) {
    const { x, z, tx, tz } = this.built.road.at(along, left);
    // Narrow screens need to stand further back to fit the same width of road.
    const d = distance * (fit ? Math.max(1, Math.min(1.9, 1.25 / this.camera.aspect)) : 1);
    const e = (rise * Math.PI) / 180,
      a = (turn * Math.PI) / 180;
    const back = new THREE.Vector3(-tx, 0, -tz).applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
    return [x, 0, z, x + back.x * d * Math.cos(e), d * Math.sin(e), z + back.z * d * Math.cos(e)];
  }
  private place([x, y, z, cx, cy, cz]: number[]) {
    this.controls.target.set(x, y, z);
    this.camera.position.set(cx, cy, cz);
    this.controls.update();
    this.dirty = true;
  }
  private travel(to: number[], time = 1900) {
    if (this.options.still) return this.place(to);
    const from = [...this.controls.target.toArray(), ...this.camera.position.toArray()];
    const far = Math.hypot(to[0] - from[0], to[2] - from[2]);
    this.flight = { from, to, start: 0, time, hop: time > 1000 ? Math.min(2600, far * 0.35) : 0 };
  }
  private advance(now: number) {
    const f = this.flight!;
    f.start ||= now;
    const t = Math.min(1, (now - f.start) / f.time);
    const k = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
    const mix = f.to.map((v, i) => f.from[i] + (v - f.from[i]) * k);
    // Swing and pull in around the target, instead of cutting straight through it.
    const arm = (v: number[]) => new THREE.Vector3(v[3] - v[0], v[4] - v[1], v[5] - v[2]);
    const a = new THREE.Spherical().setFromVector3(arm(f.from)),
      b = new THREE.Spherical().setFromVector3(arm(f.to));
    let round = b.theta - a.theta;
    round -= Math.round(round / (2 * Math.PI)) * 2 * Math.PI;
    const reach = Math.exp(Math.log(a.radius) + (Math.log(b.radius) - Math.log(a.radius)) * k);
    const at = new THREE.Vector3().setFromSpherical(
      new THREE.Spherical(
        reach + Math.sin(Math.PI * k) * f.hop,
        a.phi + (b.phi - a.phi) * k,
        a.theta + round * k,
      ),
    );
    this.place([mix[0], mix[1], mix[2], mix[0] + at.x, mix[1] + at.y, mix[2] + at.z]);
    if (t === 1) this.flight = undefined;
  }
  private distance = () => this.camera.position.distanceTo(this.controls.target);
  private rise = () => 90 - (this.controls.getPolarAngle() * 180) / Math.PI;
  private where = () => this.built.road.locate(this.controls.target.x, this.controls.target.z);
  private bearing(along: number) {
    const { tx, tz } = this.built.road.at(along);
    const { x, z } = this.camera.position.clone().sub(this.controls.target);
    return ((Math.atan2(-z, x) - Math.atan2(tz, -tx)) * 180) / Math.PI;
  }
  private keepNear() {
    const { target } = this.controls;
    const before = target.clone();
    target.y = 0;
    const { along, away } = this.where();
    if (away > 420) {
      const edge = this.built.road.at(along, 0);
      target.x = edge.x + ((target.x - edge.x) * 420) / away;
      target.z = edge.z + ((target.z - edge.z) * 420) / away;
    }
    this.camera.position.add(target.clone().sub(before));
  }
  private key(e: KeyboardEvent) {
    const move = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (move)
      this.slide(Math.max(0, Math.min(corridorEnd, this.where().along + move * this.distance() * 0.25)));
    else if (e.key === "+" || e.key === "=" || e.key === "ArrowUp") this.zoom(0.7);
    else if (e.key === "-" || e.key === "ArrowDown") this.zoom(1.4);
    else return;
    e.preventDefault();
  }
  private press(e: PointerEvent) {
    const from = this.down;
    this.down = undefined;
    if (!from || e.button || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 5) return;
    const box = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(
        ((e.clientX - box.left) / box.width) * 2 - 1,
        1 - ((e.clientY - box.top) / box.height) * 2,
      ),
      this.camera,
    );
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0)), new THREE.Vector3());
    if (!hit) return;
    const { along, away } = this.built.road.locate(hit.x, hit.z);
    // From high up a tap means "take me there". Close in, it marks a place to report.
    if (this.distance() > 1500) this.travel(this.shot([along, 240, 28, 28]));
    else if (away < 600) this.options.onPress(fromMetres(hit.x, hit.z));
  }

  /* Every frame */

  private loop = (now: number) => {
    this.frame = requestAnimationFrame(this.loop);
    const gap = this.last ? Math.min(100, now - this.last) : 16;
    this.last = now;
    if (this.touring && !this.flight) {
      const next = this.where().along + (gap / 1000) * 62;
      if (next > corridorEnd - 60) this.tour(false);
      else this.place(this.shot([next, 260, 24, 14]));
    }
    if (this.flight) this.advance(now);
    this.controls.update();
    if (this.dirty) this.keepNear();
    const moving = !this.options.still;
    if (moving) this.clock += gap / 1000;
    if (moving || this.dirty) this.draw(now);
    // Trade sharpness for smoothness on slower devices.
    if (gap > 40) this.slow++;
    else this.slow = Math.max(0, this.slow - 0.5);
    if (this.slow > 40 && this.ratio > 0.8) {
      this.ratio *= 0.75;
      this.slow = 0;
      this.resize();
    }
  };
  private draw(now: number) {
    if (this.light === "live" && Math.abs(Date.now() - this.lit) > 60000) this.relight();
    const distance = this.distance();
    this.camera.near = Math.max(0.4, Math.min(260, distance * 0.05));
    this.camera.far = distance * 6 + 30000;
    this.camera.updateProjectionMatrix();
    this.sky.position.copy(this.camera.position);
    this.sky.scale.setScalar(this.camera.near * 3);
    (this.scene.fog as THREE.FogExp2).density = Math.min(
      1 / Math.max(900, this.visibility * 1000),
      0.42 / distance,
      1 / 5500,
    );
    const far = smoothstep(420, 1300, distance);
    this.bands.visible = far > 0.01;
    this.bands.material.uniforms.fade.value = far * 0.96;
    this.bands.material.uniforms.wide.value = Math.max(5, distance * 0.0052);
    this.built.dark.visible = this.built.dark.userData.on && distance < 2600;
    if (distance < 1500) this.moveTraffic();
    for (const t of this.traffic) {
      t.body.visible = distance < 1500;
      t.lamp.visible = distance < 1500 && this.built.dark.userData.on;
    }
    if (!this.options.still)
      for (const { part, base, phase } of this.built.spinners)
        part.rotation.y = base + Math.sin(this.clock * 0.45 + phase) * 0.5;
    this.shade(distance);
    this.renderer.render(this.scene, this.camera);
    this.placeLabels(distance);
    this.tell(now, distance);
    this.dirty = false;
  }
  private tell(now: number, distance: number) {
    if (now - this.toldAt < 140) {
      return;
    }
    const { along, away } = this.where();
    const key = Math.round(along / 10) + ":" + Math.round(Math.log(distance) * 20);
    if (key === this.told) return;
    this.told = key;
    this.toldAt = now;
    this.canvas.dataset.along = String(Math.round(along));
    this.canvas.dataset.distance = String(Math.round(distance));
    this.options.onView({ along, distance, onRoad: away < 60 });
  }
  private resize() {
    const box = this.canvas.parentElement!;
    const { clientWidth: w, clientHeight: h } = box;
    if (!w || !h) return;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  /* Light */

  private relight() {
    this.lit = Date.now();
    const { height, bearing } =
      this.light === "live"
        ? sun(this.lit)
        : this.light === "day"
          ? { height: 46, bearing: 205 }
          : { height: -30, bearing: 300 };
    const day = smoothstep(-7, 9, height),
      low = day * (1 - smoothstep(6, 24, height));
    const a = (bearing * Math.PI) / 180,
      // The moon stands in for the sun after dark.
      e = (Math.max(height, day > 0.08 ? 4 : 48) * Math.PI) / 180;
    const direction = new THREE.Vector3(
      Math.sin(a) * Math.cos(e),
      Math.sin(e),
      -Math.cos(a) * Math.cos(e),
    );
    this.sunlight.userData.direction = direction;
    const mix = (night: string, noon: string, dusk: string) =>
      new THREE.Color(night).lerp(new THREE.Color(noon), day).lerp(new THREE.Color(dusk), low * 0.72);
    this.sunlight.color = mix("#a8b7d6", "#fff3dc", "#ffa862");
    this.sunlight.intensity = 0.75 + 2.5 * day - low * 0.7;
    this.skylight.color = mix("#66799a", "#d5e6fb", "#d9b3a4");
    this.skylight.groundColor = mix("#2c3444", "#94866c", "#7c5f52");
    this.skylight.intensity = 0.95 + 0.85 * day;
    const horizon = mix("#1b2a42", "#cfdbe5", "#eab285");
    const { top, low: bottom, glow, sun: at } = this.sky.material.uniforms;
    top.value = mix("#060d1c", "#5e97cf", "#5f7599");
    bottom.value = horizon;
    glow.value = mix("#1d2a44", "#fff0d0", "#ff9d55");
    at.value = direction;
    this.scene.fog!.color = horizon;
    this.renderer.toneMappingExposure = 0.95 + 0.25 * (1 - day);
    for (const n of this.built.night) n.material.emissiveIntensity = n.full * (1 - day);
    this.built.dark.userData.on = day < 0.45;
    this.overlay.dataset.dark = String(day < 0.45);
    this.dirty = true;
  }
  private shade(distance: number) {
    const direction: THREE.Vector3 = this.sunlight.userData.direction;
    const on = distance < 1600;
    this.sunlight.castShadow = on;
    const reach = Math.max(70, Math.min(900, distance * 1.15));
    const step = (reach * 2) / this.sunlight.shadow.mapSize.x;
    const { target } = this.controls;
    // Move in whole texels so that shadow edges do not crawl.
    this.sunlight.target.position.set(
      Math.round(target.x / step) * step,
      0,
      Math.round(target.z / step) * step,
    );
    this.sunlight.position.copy(this.sunlight.target.position).addScaledVector(direction, 1400);
    if (!on) return;
    const c = this.sunlight.shadow.camera;
    if (Math.abs(c.right - reach) > reach * 0.02) {
      c.left = c.bottom = -reach;
      c.right = c.top = reach;
      c.near = 100;
      c.far = 3200;
      c.updateProjectionMatrix();
    }
  }

  /* Coloured lines that show the state of the road from far away */

  private makeBands() {
    const { road } = this.built;
    const position: number[] = [],
      aside: number[] = [],
      run: number[] = [],
      index: number[] = [];
    for (const k of [1, -1])
      for (let s = 0; s <= corridorEnd; s += 20) {
        const p = road.at(s, 0),
          n = position.length / 3;
        for (const e of [0.12, 1]) {
          position.push(p.x, 4, p.z);
          aside.push(p.tz * k * e, -p.tx * k * e);
          run.push(s);
        }
        if (s) index.push(n - 2, n - 1, n, n - 1, n + 1, n);
      }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute("aside", new THREE.Float32BufferAttribute(aside, 2));
    geometry.setAttribute("run", new THREE.Float32BufferAttribute(run, 1));
    geometry.setAttribute("tone", new THREE.Float32BufferAttribute(new Float32Array(run.length * 4), 4));
    geometry.setIndex(index);
    const bands = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        transparent: true,
        depthTest: false,
        side: THREE.DoubleSide,
        uniforms: { wide: { value: 10 }, fade: { value: 1 } },
        vertexShader: `attribute vec2 aside; attribute float run; attribute vec4 tone; uniform float wide;
          varying vec4 vTone; varying float vRun;
          void main() { vTone = tone; vRun = run / wide; vec3 p = position; p.xz += aside * wide * 1.5;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
        fragmentShader: `uniform float fade; varying vec4 vTone; varying float vRun;
          void main() { if (vTone.a > 0.5 && fract(vRun / 3.4) > 0.66) discard;
            gl_FragColor = vec4(vTone.rgb, fade);
            #include <colorspace_fragment>
          }`,
      }),
    );
    bands.renderOrder = 20;
    bands.frustumCulled = false;
    this.scene.add(bands);
    return bands;
  }
  private colorBands() {
    const run = this.bands.geometry.attributes.run,
      tone = this.bands.geometry.attributes.tone;
    for (let i = 0; i < run.count; i++) {
      const side = i < run.count / 2 ? "east" : "west";
      const condition = this.condition(run.getX(i), side);
      const c = new THREE.Color(condition ? conditions[condition].color : "#cfd8e3");
      tone.setXYZW(i, c.r, c.g, c.b, condition === "Closed" ? 1 : 0);
    }
    tone.needsUpdate = true;
  }
  private condition(s: number, side: Side) {
    const { from, until, span } = contraflow;
    if (side === "west" && s >= span[0] && s < span[1] && this.step >= from && this.step < until)
      return "Two-way" as const;
    return surfaces[stateAt(segmentAt(s)[side], this.step)].condition;
  }

  /* Traffic. It shows how each side is used. It is not a live count. */

  private shutAt = (s: number) =>
    this.built.closed[this.step] && s > contraflow.span[0] - 45 && s < contraflow.span[1] + 10;
  private timetable(side: Side) {
    const list: number[] = [];
    let s = side === "east" ? 0 : corridorEnd;
    while (s >= 0 && s <= corridorEnd) {
      list.push(s);
      const state = stateAt(segmentAt(s)[side], this.step);
      const speed = this.shutAt(s) ? 5.5 : state === "works" ? 7.5 : 11;
      s += (side === "east" ? 1 : -1) * speed * 0.5;
    }
    return new Float32Array(list);
  }
  private makeTraffic(every: number) {
    const dice = random(4242);
    const paints = [
      "#e9e9e6",
      "#e9e9e6",
      "#c9ccd0",
      "#8e959c",
      "#2d3238",
      "#a63a31",
      "#2f5f94",
      "#6d7a55",
    ];
    for (const side of ["east", "west"] as const)
      for (let t = 0; t < 1750; t += every)
        if (dice() < 0.8) this.cars.push({ side, offset: t, lane: Math.floor(dice() * 3) });
    const kinds = [
      { share: 0.68, body: models.car(), lamp: models.lamps(4.2, 0.6) },
      { share: 0.22, body: models.rickshaw(), lamp: models.lamps(2.5, 0.4) },
      { share: 0.1, body: models.minibus(), lamp: models.lamps(7.4, 0.85, 0.9) },
    ];
    const pick = this.cars.map(() => {
      const v = dice();
      return v < kinds[0].share ? 0 : v < kinds[0].share + kinds[1].share ? 1 : 2;
    });
    const bodyMaterial = new THREE.MeshLambertMaterial({ vertexColors: true }),
      lampMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });
    kinds.forEach((kind, k) => {
      const ids = pick.flatMap((p, i) => (p === k ? [i] : []));
      const body = new THREE.InstancedMesh(kind.body, bodyMaterial, ids.length),
        lamp = new THREE.InstancedMesh(kind.lamp, lampMaterial, ids.length);
      lamp.instanceMatrix = body.instanceMatrix;
      body.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      ids.forEach((_, i) =>
        body.setColorAt(
          i,
          new THREE.Color(k === 1 ? "#ffffff" : paints[Math.floor(dice() * paints.length)]),
        ),
      );
      body.castShadow = true;
      body.frustumCulled = lamp.frustumCulled = false;
      this.scene.add(body, lamp);
      this.traffic.push({ body, lamp, ids });
    });
  }
  private moveTraffic() {
    const { road } = this.built,
      spot = this.spot;
    for (const { body, ids } of this.traffic) {
      const m = body.instanceMatrix.array;
      ids.forEach((id, i) => {
        const { side, offset, lane } = this.cars[id];
        const table = this.times[side];
        const t = ((this.clock + offset) * 2) % (table.length - 1),
          n = Math.floor(t);
        const s = table[n] + (table[n + 1] - table[n]) * (t - n);
        const g = road.gap(s),
          works = stateAt(segmentAt(s)[side], this.step) === "works";
        let across = lanes[works ? lane % 2 : lane],
          y: number;
        if (side === "east") {
          const cross =
            this.built.closed[this.step] &&
            smoothstep(contraflow.span[0] - 75, contraflow.span[0] - 8, s) *
              (1 - smoothstep(contraflow.span[1] + 5, contraflow.span[1] + 75, s));
          across = g + across + (cross ? (-(g - 3.3) - g - across) * cross : 0);
          y = lift(s, across > 0 ? "east" : "west");
        } else {
          if (this.shutAt(s)) across = lane === 2 ? 3.8 : 1.2;
          across = -(g + across);
          y = lift(s, "west");
        }
        road.at(s, across, spot);
        const k = side === "east" ? 1 : -1,
          o = i * 16;
        m[o] = spot.tx * k;
        m[o + 2] = spot.tz * k;
        m[o + 5] = 1;
        m[o + 8] = -spot.tz * k;
        m[o + 10] = spot.tx * k;
        m[o + 12] = spot.x;
        m[o + 13] = y + 0.08;
        m[o + 14] = spot.z;
        m[o + 15] = 1;
      });
      body.instanceMatrix.needsUpdate = true;
    }
  }

  /* Names and notes, as page elements over the picture */

  private tag(kind: "button" | "span" | "div", name: string, text: string, note = "") {
    const el = document.createElement(kind);
    el.className = name;
    el.append(text);
    if (note) {
      const small = document.createElement("small");
      small.textContent = note;
      el.append(small);
    }
    if (el instanceof HTMLButtonElement) el.type = "button";
    this.overlay.append(el);
    return el;
  }
  private makeLabels() {
    const { road } = this.built;
    const add = (
      el: HTMLElement,
      s: number,
      left: number,
      y: number,
      range: [number, number],
      rank: number,
      active: (step: number) => boolean = () => true,
    ) => {
      const p = road.at(s, left);
      this.labels.push({
        el,
        at: new THREE.Vector3(p.x, y, p.z),
        near: range[0],
        far: range[1],
        rank,
        active,
      });
    };
    const main = [
      "Numaish Chowrangi",
      "Jail Chowrangi",
      "Hassan Square",
      "NIPA Chowrangi",
      "Karachi University",
      "Safoora Chowrangi",
    ];
    for (const l of landmarks)
      add(
        this.tag("span", "tag3d place", l.name),
        l.at,
        -34,
        6,
        [0, main.includes(l.name) ? 32000 : 2600],
        /Numaish|Safoora/.test(l.name) ? 2 : main.includes(l.name) ? 3 : 5,
      );
    const planned = (step: number) => !!steps[step].planned;
    for (const w of spots) {
      const el = this.tag("button", "tag3d work", w.name);
      el.style.setProperty("--pin", conditions[w.condition].color);
      el.addEventListener("click", () => this.options.onSelect(w.id));
      const opens = structures.find((x) => x.work === w.id)?.opens;
      add(el, w.id === "ku-uturn" ? w.span[0] - 65 : w.span[0], 0, 15, [0, 3200], 2, (step) =>
        opens !== undefined
          ? step >= opens
          : w.id === "globe"
            ? step >= NOW
            : step >= contraflow.from && !planned(step),
      );
    }
    for (const w of works.filter((x) => x.sides)) {
      const el = this.tag("button", "tag3d work", w.name);
      el.style.setProperty("--pin", conditions[w.condition].color);
      el.addEventListener("click", () => this.options.onSelect(w.id));
      add(
        el,
        (w.span[0] + w.span[1]) / 2,
        0,
        15,
        [2600, 32000],
        w.condition === "Closed" ? 1 : 4,
        (step) => step === NOW,
      );
    }
    const note = (
      s: number,
      left: number,
      text: string,
      small: string,
      active: (step: number) => boolean,
      far = 420,
    ) => add(this.tag("div", "tag3d note", text, small), s, left, 3.2, [0, far], 1, active);
    const g = (s: number) => road.gap(s);
    const dug = (step: number) => stateAt(segments[3].east, step) === "dug";
    const now = (step: number) => step === NOW;
    note(
      gaps.pipe,
      g(gaps.pipe) + 2,
      "Water mains going in",
      "Monthly progress not published",
      (step) => dug(step) && step < NOW,
      700,
    );
    note(
      gaps.pipe,
      g(gaps.pipe) + 2,
      "About 40 ft of pipe still to lay",
      "Exact spot not published",
      now,
      700,
    );
    note(
      gaps.cable,
      g(gaps.cable),
      "K-Electric line in the way",
      "100 ft to dig. Exact spot not published",
      now,
      700,
    );
    note(pipe.tested + 150, g(pipe.tested + 150) + 1.6, "96-inch water main", "2.4 m across", dug, 230);
    note(pipe.tested + 172, g(pipe.tested + 172) - 1.5, "72-inch water main", "1.8 m across", dug, 230);
    for (const s of [pipe.from + 420, pipe.tested - 260])
      note(
        s,
        g(s),
        "Pipe laid and tested",
        "Lanes not rebuilt yet",
        (step) => stateAt(segments[2].east, step) === "tested",
      );
    for (const [s, k] of [
      [3500, 1],
      [4400, -1],
      [8800, 1],
    ])
      note(
        s,
        k * g(s),
        "Rebuilt lanes, open",
        "Reported 13 July 2026",
        (step) => stateAt(segments[1].east, step) === "new" && !planned(step),
      );
    for (const s of [1900, 3900, 10600, 12600])
      note(
        s,
        0,
        "Bus lanes not started again",
        "Waiting for a contractor",
        (step) => stateAt(segments[1].track, step) === "waiting",
      );
    for (const s of [14150])
      note(s, 0, "Red Line bus lanes", "Under construction", (step) => !planned(step));
    for (const s of [2100, 6700, 10500, 14100]) note(s, 0, "Red Line bus lanes", "Planned", planned);
  }
  private placeLabels(distance: number) {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const point = new THREE.Vector3();
    // Stay clear of the page controls that sit over the picture.
    const taken: [number, number, number, number][] = [
      ...this.canvas.parentElement!.querySelectorAll<HTMLElement>("[data-cover]"),
    ].map((e) => {
      const { offsetLeft: x, offsetTop: y } = e;
      return [x, y, x + e.offsetWidth, y + e.offsetHeight];
    });
    for (const l of [...this.pinned, ...this.labels].sort((a, b) => a.rank - b.rank)) {
      let show = distance >= l.near && distance <= l.far && l.active(this.step);
      if (show) {
        point.copy(l.at).project(this.camera);
        const depth = this.camera.position.distanceTo(l.at);
        show =
          Math.abs(point.x) < 1.05 &&
          Math.abs(point.y) < 1.05 &&
          point.z < 1 &&
          depth < Math.max(l.far * 1.6, distance * 2.2);
      }
      if (show) {
        const x = ((point.x + 1) / 2) * w,
          y = ((1 - point.y) / 2) * h;
        const wide = (l.el.offsetWidth || 120) / 2 + 4,
          tall = (l.el.offsetHeight || 26) + 5;
        const box: [number, number, number, number] = [x - wide, y - tall, x + wide, y];
        show =
          box[0] > 0 &&
          box[2] < w &&
          box[1] > 0 &&
          !taken.some((t) => t[0] < box[2] && t[2] > box[0] && t[1] < box[3] && t[3] > box[1]);
        if (show) {
          taken.push(box);
          l.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
        }
      }
      l.el.classList.toggle("on", show);
    }
  }
}
