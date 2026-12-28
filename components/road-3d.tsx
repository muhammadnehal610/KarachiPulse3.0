"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Bus,
  ChevronLeft,
  ChevronRight,
  CloudSun,
  Droplets,
  Info,
  Layers2,
  Map as MapIcon,
  Maximize2,
  MessageSquareWarning,
  Minimize2,
  Minus,
  Moon,
  Pause,
  Plane,
  Plus,
  Route,
  RotateCw,
  ScanLine,
  Sun,
} from "lucide-react";
import { conditions, corridorEnd, landmarks, type Condition } from "@/data/corridor";
import { placeName, type Point } from "@/data/projects";
import {
  contraflow,
  mainLength,
  mainTested,
  NOW,
  pipe,
  rebuilt,
  segmentAt,
  segments,
  stateAt,
  steps,
  surfaces,
  tracks,
} from "@/data/road-stages";
import { eastbound } from "@/data/corridor-geometry";
import { pointAt } from "@/lib/geo";
import type { Light, Pin, RoadScene, View } from "@/lib/road3d/scene";
import { useCity } from "./context";
import { dayMonth } from "./ui";

type Props = {
  selected?: string;
  /** Changes whenever the reader asks to be taken to `selected` again. */
  trip: number;
  pins: Pin[];
  pressed?: Point;
  press: (p?: Point) => void;
  select: (id: string) => void;
  openPin: (id: string) => void;
  leave: () => void;
};
type Reading = { label: string; condition?: Condition };
/** Which way each side is reported at one place and time. */
function readings(along: number, step: number): { east: Reading; west: Reading; track: Reading } {
  const g = segmentAt(along);
  const shared =
    along >= contraflow.span[0] &&
    along < contraflow.span[1] &&
    step >= contraflow.from &&
    step < contraflow.until;
  return {
    east: surfaces[stateAt(g.east, step)],
    west: shared
      ? { label: "Open, carries both directions", condition: "Two-way" }
      : surfaces[stateAt(g.west, step)],
    track: tracks[stateAt(g.track, step)],
  };
}
const color = (r: Reading) => (r.condition ? conditions[r.condition].color : "#a9b7c8");
const nearest = (along: number) =>
  landmarks.reduce((a, b) => (Math.abs(a.at - along) < Math.abs(b.at - along) ? a : b));
const lights: { id: Light; label: string; Icon: typeof Sun }[] = [
  { id: "live", label: "Karachi’s light right now", Icon: CloudSun },
  { id: "day", label: "Daylight", Icon: Sun },
  { id: "night", label: "Night", Icon: Moon },
];

export function Road3D({ selected, trip, pins, pressed, press, select, openPin, leave }: Props) {
  const { report, news, started } = useCity();
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<RoadScene>();
  const [failed, setFailed] = useState<"device" | "network">();
  const [attempt, retry] = useState(0);
  const [view, setView] = useState<View>({ along: contraflow.span[0], distance: 11500, onRoad: true });
  const [step, setStep] = useState(NOW);
  const [light, setLight] = useState<Light>("live");
  const [pipes, showPipes] = useState(false);
  const [touring, setTouring] = useState(false);
  const [wide, setWide] = useState(false);
  const calls = useRef({ press, select, openPin });
  useEffect(() => {
    calls.current = { press, select, openPin };
  });

  useEffect(() => {
    let gone = false,
      made: RoadScene | undefined;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const seen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      made?.run(visible && !document.hidden);
    });
    let visible = true;
    const toggle = () => made?.run(visible && !document.hidden);
    async function build() {
      if (!document.createElement("canvas").getContext("webgl2")) {
        setFailed("device");
        return;
      }
      const loaded = await Promise.all([
        import("@/lib/road3d/scene"),
        fetch("/map/corridor.json").then((r) => {
          if (!r.ok) throw Error("Ground " + r.status);
          return r.json();
        }),
      ]).catch(() => undefined);
      if (gone) return;
      if (!loaded) {
        setFailed("network");
        return;
      }
      try {
        const [{ RoadScene }, ground] = loaded;
        made = new RoadScene(canvas.current!, overlay.current!, ground, {
          still,
          onView: setView,
          onTour: setTouring,
          onSelect: (id) => calls.current.select(id),
          onPin: (id) => calls.current.openPin(id),
          onPress: (p) => calls.current.press(p),
        });
      } catch (error) {
        console.error(error);
        setFailed("device");
        return;
      }
      seen.observe(canvas.current!);
      made.run(!document.hidden);
      setScene(made);
    }
    build();
    document.addEventListener("visibilitychange", toggle);
    return () => {
      gone = true;
      seen.disconnect();
      document.removeEventListener("visibilitychange", toggle);
      made?.dispose();
      setScene(undefined);
    };
  }, [attempt]);

  useEffect(() => scene?.setStep(step), [scene, step]);
  useEffect(() => scene?.setLight(light), [scene, light]);
  useEffect(() => scene?.setPipes(pipes), [scene, pipes]);
  useEffect(() => scene?.setPins(pins, pressed), [scene, pins, pressed]);
  const outlook = news.feed?.outlook;
  const visibility = outlook?.visibility;
  useEffect(() => {
    if (visibility) scene?.setHaze(visibility);
  }, [scene, visibility]);
  // Open on the dug-up stretch: it is the part people most need to see.
  useEffect(() => scene?.fly(selected ?? "hassan-nipa"), [scene, selected, trip]);

  useEffect(() => {
    if (!wide) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) setWide(false);
    };
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", close);
    return () => {
      document.body.style.overflow = before;
      document.removeEventListener("keydown", close);
    };
  }, [wide]);

  // Keep the chosen stage in sight on narrow screens, without moving the page.
  const timeline = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const list = timeline.current,
      item = list?.children[step] as HTMLElement | undefined;
    if (list && item)
      list.scrollLeft = item.offsetLeft - list.offsetLeft - (list.clientWidth - item.offsetWidth) / 2;
  }, [step]);

  const go = useCallback((i: number) => setStep(Math.max(0, Math.min(steps.length - 1, i))), []);
  const now = steps[step];
  const { along } = view;
  const place = nearest(along);
  const here = readings(along, step);
  const km = rebuilt(step),
    total = corridorEnd / 1000,
    tested = mainTested(step);
  const nextLight = lights[(lights.findIndex((l) => l.id === light) + 1) % lights.length];
  const Lit = lights.find((l) => l.id === light)!.Icon;
  const band = (side: "east" | "west") =>
    "linear-gradient(90deg," +
    segments
      .map((g) => {
        const c = color(readings(g.span[0] + 1, step)[side]);
        return `${c} ${(g.span[0] / corridorEnd) * 100}%, ${c} ${(g.span[1] / corridorEnd) * 100}%`;
      })
      .join(",") +
    ")";
  const reportHere = () => {
    const point = pressed ?? pointAt(eastbound, along);
    if (wide) setWide(false);
    report({ point, location: placeName(point) });
  };

  if (failed)
    return (
      <div className="road3d-fail" role="alert">
        <Info size={22} />
        <strong>
          {failed === "device" ? "This device can’t show the 3D view" : "The 3D view didn’t load"}
        </strong>
        <p>
          {failed === "device"
            ? "Its browser has 3D graphics turned off or unavailable. The map shows the same closures."
            : "Check your connection and try again."}
        </p>
        <div>
          {failed === "network" && (
            <button
              className="secondary"
              onClick={() => {
                setFailed(undefined);
                retry((n) => n + 1);
              }}
            >
              Try again
            </button>
          )}
          <button className="primary" onClick={leave}>
            <MapIcon size={16} /> Open the map
          </button>
        </div>
      </div>
    );
  return (
    <div className={"road3d" + (wide ? " wide" : "")} ref={shell}>
      <div className="road3d-stage">
        <canvas
          ref={canvas}
          tabIndex={0}
          data-ready={!!scene}
          aria-label="3D model of University Road. Arrow left and right move along the road, plus and minus zoom."
        />
        <div className="road3d-tags" ref={overlay} />
        {!scene && (
          <div className="road3d-wait" role="status">
            <span className="spin" /> Building the road in 3D
          </div>
        )}
        <div className="road3d-now" data-cover aria-live="off">
          <strong>{view.distance > 4000 ? "Whole road" : "Near " + place.name}</strong>
          {view.distance <= 4000 && (
            <dl>
              <dt>To Safoora</dt>
              <dd style={{ "--dot": color(here.east) } as React.CSSProperties}>{here.east.label}</dd>
              <dt>To Numaish</dt>
              <dd style={{ "--dot": color(here.west) } as React.CSSProperties}>{here.west.label}</dd>
              <dt>Bus lanes</dt>
              <dd style={{ "--dot": color(here.track) } as React.CSSProperties}>{here.track.label}</dd>
            </dl>
          )}
        </div>
        <div className="map-controls road3d-controls" data-cover>
          <div>
            <button type="button" onClick={() => scene?.zoom(0.55)} aria-label="Zoom in">
              <Plus />
            </button>
            <button type="button" onClick={() => scene?.zoom(1.8)} aria-label="Zoom out">
              <Minus />
            </button>
            <button type="button" onClick={() => scene?.turn(Math.PI / 4)} aria-label="Turn the view">
              <RotateCw />
            </button>
          </div>
          <button
            type="button"
            onClick={() => scene?.fly()}
            aria-label="Show the whole road"
            title="Whole road"
          >
            <ScanLine />
          </button>
          <button
            type="button"
            onClick={() => setLight(nextLight.id)}
            aria-label={
              "Light: " + lights.find((l) => l.id === light)!.label + ". Change to " + nextLight.label
            }
            title={lights.find((l) => l.id === light)!.label}
          >
            <Lit />
          </button>
          <button
            type="button"
            onClick={() => setWide(!wide)}
            aria-label={wide ? "Exit full screen" : "Full screen"}
            title={wide ? "Exit full screen" : "Full screen"}
          >
            {wide ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
        <div className="road3d-tools" data-cover>
          <button
            type="button"
            className="chip"
            aria-pressed={touring}
            onClick={() => scene?.tour(!touring)}
            disabled={!scene}
          >
            {touring ? <Pause size={15} /> : <Plane size={15} />} {touring ? "Stop" : "Fly the road"}
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={pipes}
            onClick={() => {
              showPipes(!pipes);
              if (!pipes && (along < pipe.from || along > pipe.to || view.distance > 1500))
                scene?.slide(pipe.tested - 240);
            }}
            disabled={!scene}
          >
            <Layers2 size={15} /> See the pipes
          </button>
          <button type="button" className="chip hot" onClick={reportHere} disabled={!scene}>
            <MessageSquareWarning size={15} /> {pressed ? "Report this spot" : "Report here"}
          </button>
        </div>
      </div>
      <div className="road3d-deck">
        <label className="road3d-road">
          <span>
            <Route size={14} /> Move along the road
          </span>
          <span className="road3d-slider">
            <i style={{ background: band("east") }} />
            <i style={{ background: band("west") }} />
            <input
              type="range"
              min={0}
              max={corridorEnd}
              step={20}
              value={Math.round(along / 20) * 20}
              aria-valuetext={"Near " + place.name}
              onChange={(e) => scene?.slide(+e.target.value)}
            />
          </span>
          <small>
            <span>Numaish</span>
            <span>Hassan Sq</span>
            <span>NIPA</span>
            <span>Safoora</span>
          </small>
        </label>
        <div className="road3d-time">
          <button
            className="icon-btn small"
            onClick={() => go(step - 1)}
            disabled={!step}
            aria-label="Earlier"
          >
            <ChevronLeft />
          </button>
          <ol ref={timeline}>
            {steps.map((s, i) => (
              <li key={s.id}>
                <button
                  aria-current={i === step ? "step" : undefined}
                  className={(s.planned ? "plan" : "") + (i < step ? " past" : "")}
                  onClick={() => go(i)}
                >
                  {s.when}
                </button>
              </li>
            ))}
          </ol>
          <button
            className="icon-btn small"
            onClick={() => go(step + 1)}
            disabled={step === steps.length - 1}
            aria-label="Later"
          >
            <ChevronRight />
          </button>
        </div>
        <div className="road3d-story">
          <div aria-live="polite">
            <h3>{now.title}</h3>
            <p>
              {now.text}{" "}
              {now.sources.map((s) => (
                <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer">
                  {s.publisher}, {dayMonth(s.date)}
                  <ArrowUpRight size={12} />
                </a>
              ))}
            </p>
          </div>
          <dl>
            <div>
              <dt>
                <Route size={14} /> Lanes rebuilt and open
              </dt>
              <dd>
                {km ? "About " + km.toFixed(1) : "0"} of {total.toFixed(1)} km
              </dd>
              <meter min={0} max={total} value={km} aria-label="Lanes rebuilt and open" />
            </div>
            <div>
              <dt>
                <Droplets size={14} /> Water main tested
              </dt>
              <dd>
                {tested} of {mainLength} km
              </dd>
              <meter min={0} max={mainLength} value={tested} aria-label="Water main tested" />
            </div>
            <div>
              <dt>
                <Bus size={14} /> Red Line, all 26.6 km
              </dt>
              <dd>
                {now.planned ? "Finished" : step >= 4 ? "Less than half done" : "No figure published"}
              </dd>
            </div>
          </dl>
        </div>
        <p className="road3d-truth">
          <Info size={14} />
          <span>
            This is a model built from news reports, newest {dayMonth(steps[NOW].sources[0].date)}. It is
            not a live camera.{" "}
            {light === "live" && started > 0
              ? "The daylight matches Karachi now"
              : "The light is set by you"}
            {light === "live" && outlook ? `, ${Math.round(outlook.temperature)}°C.` : "."} Cars,
            machines and trench depth are for illustration. Buildings come from OpenStreetMap, where many
            are missing.
          </span>
        </p>
      </div>
    </div>
  );
}
