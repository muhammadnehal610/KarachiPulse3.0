import { corridorEnd, landmarks, src, type Condition, type Source } from "./corridor.ts";

/*
 * What the University Road 3D view shows, and when. Each step follows a published report. Between
 * reports nothing is filled in: a stretch keeps its last reported state. To add progress, add a step,
 * then set the new state in `segments` from that step onwards.
 */
export type Step = {
  id: string;
  /** Short label for the timeline. */
  when: string;
  title: string;
  text: string;
  sources: Source[];
  planned?: boolean;
};
export const steps: Step[] = [
  {
    id: "dig",
    when: "Nov 2025",
    title: "Digging starts for the water mains",
    text: "Work begins on 96-inch and 72-inch K-IV mains between Hassan Square and NIPA. It was due to end on 30 December 2025.",
    sources: [src.pipeline],
  },
  {
    id: "contract",
    when: "Apr 2026",
    title: "The Red Line contract is cancelled",
    text: "Numaish to Mosamiyat loses its builder. FWO takes over the traffic lanes and drains. The bus corridor waits for a new contractor.",
    sources: [src.fwo, src.tour],
  },
  {
    id: "lanes",
    when: "Jul 2026",
    title: "The first rebuilt lanes open",
    text: "Jail Road to Hassan Square opens in both directions. NIPA to Safari Park is already open.",
    sources: [src.reopened],
  },
  {
    id: "mosamiyat",
    when: "Sep 2026",
    title: "Mosamiyat flyover is inaugurated",
    text: "The flyover sits where the two halves of the Red Line project meet.",
    sources: [src.mosamiyat],
  },
  {
    id: "tested",
    when: "Oct 2026",
    title: "Half of the water main passes its test",
    text: "About 1.4 km from Hassan Square to Baitul Mukarram Mosque is laid and pressure-tested. The other 1.3 km is not finished.",
    sources: [src.handover],
  },
  {
    id: "uturn",
    when: "Nov 2026",
    title: "The elevated U-turn opens, and NIPA traffic is diverted",
    text: "The U-turn near Karachi University opens on 5 November. From 14 November, NIPA-bound traffic at Hassan Square moves to the opposite side.",
    sources: [src.uturn, src.closure],
  },
  {
    id: "now",
    when: "Now",
    title: "Latest reported state",
    text: "About 40 ft of pipe is still to be laid and a K-Electric line is in the way. Safoora flyover’s first level opened on 6 December.",
    sources: [src.dig, src.pipeline, src.safoora],
  },
  {
    id: "planned",
    when: "Jun 2028",
    title: "The plan: a finished Red Line",
    text: "TransKarachi’s date for the whole line. Bus lanes run down the middle, with new traffic lanes on both sides. Station places and shapes here are indicative.",
    sources: [src.tour],
    planned: true,
  },
];
export const stepIndex = (id: string) => steps.findIndex((s) => s.id === id);
export const NOW = stepIndex("now");

/** State of one side of the road. */
export type Surface = "old" | "works" | "dug" | "tested" | "closed" | "new";
/** State of the strip down the middle that will carry the buses. */
export type Track = "works" | "waiting" | "built";
/** What is written about a surface, and the condition colour it takes. */
export const surfaces: Record<Surface, { label: string; condition?: Condition }> = {
  old: { label: "Open, not rebuilt yet" },
  works: { label: "Open beside construction", condition: "Works" },
  dug: { label: "Closed, dug up for pipes", condition: "Closed" },
  tested: { label: "Closed, pipe laid and tested", condition: "Closed" },
  closed: { label: "Closed to through traffic", condition: "Closed" },
  new: { label: "Rebuilt and open", condition: "Open" },
};
export const tracks: Record<Track, { label: string; condition?: Condition }> = {
  works: { label: "Under construction", condition: "Works" },
  waiting: { label: "Waiting for a contractor", condition: "Works" },
  built: { label: "Bus lanes finished", condition: "Open" },
};

const at = (name: string) => landmarks.find((l) => l.name === name)!.at;
/** The reports give 1.4 km tested and 1.3 km left, without exact ends. These follow the landmarks named. */
export const pipe = {
  from: at("Hassan Square") + 25,
  tested: at("Baitul Mukarram Mosque"),
  to: at("Baitul Mukarram Mosque") + 1300,
};
/** Where the two reported gaps are drawn. No report says exactly where they are. */
export const gaps = { pipe: pipe.tested + 330, cable: pipe.tested + 520 };

/** `[step it starts from, state]`, in order. */
type Over<T> = [string, T][];
export type Segment = {
  work: string;
  span: [number, number];
  east: Over<Surface>;
  west: Over<Surface>;
  track: Over<Track>;
};
const lot2: Over<Track> = [
  ["dig", "works"],
  ["contract", "waiting"],
  ["planned", "built"],
];
const lot1: Over<Track> = [
  ["dig", "works"],
  ["planned", "built"],
];
const rebuilding: Over<Surface> = [
  ["dig", "works"],
  ["planned", "new"],
];
const reopened: Over<Surface> = [
  ["dig", "works"],
  ["lanes", "new"],
];
const keeps: Over<Surface> = [
  ["dig", "old"],
  ["planned", "new"],
];
export const segments: Segment[] = [
  {
    work: "numaish-jail",
    span: [0, at("Jail Chowrangi")],
    east: rebuilding,
    west: rebuilding,
    track: lot2,
  },
  {
    work: "jail-hassan",
    span: [at("Jail Chowrangi"), at("Hassan Square")],
    east: reopened,
    west: reopened,
    track: lot2,
  },
  {
    work: "hassan-nipa",
    span: [at("Hassan Square"), pipe.tested],
    east: [
      ["dig", "dug"],
      ["tested", "tested"],
      ["planned", "new"],
    ],
    west: keeps,
    track: lot2,
  },
  {
    work: "hassan-nipa",
    span: [pipe.tested, pipe.to],
    east: [
      ["dig", "dug"],
      ["planned", "new"],
    ],
    west: keeps,
    track: lot2,
  },
  {
    work: "hassan-nipa",
    span: [pipe.to, at("NIPA Chowrangi")],
    east: [
      ["dig", "closed"],
      ["planned", "new"],
    ],
    west: keeps,
    track: lot2,
  },
  {
    work: "nipa-mosamiyat",
    span: [at("NIPA Chowrangi"), at("Safari Park")],
    east: reopened,
    west: reopened,
    track: lot2,
  },
  {
    work: "nipa-mosamiyat",
    span: [at("Safari Park"), at("Mosamiyat")],
    east: rebuilding,
    west: rebuilding,
    track: lot2,
  },
  {
    work: "mosamiyat-safoora",
    span: [at("Mosamiyat"), corridorEnd],
    east: rebuilding,
    west: rebuilding,
    track: lot1,
  },
];
export function stateAt<T>(over: Over<T>, step: number): T {
  let state = over[0][1];
  for (const [from, value] of over) if (stepIndex(from) <= step) state = value;
  return state;
}
export const segmentAt = (s: number) =>
  segments.find((g) => s >= g.span[0] && s < g.span[1]) ?? segments[s < 0 ? 0 : segments.length - 1];
/** The side towards Numaish carries both directions between Hassan Square and NIPA. */
export const contraflow = {
  span: [at("Hassan Square"), at("NIPA Chowrangi")] as [number, number],
  from: stepIndex("uturn"),
  until: stepIndex("planned"),
};

/** New structures that reports say have opened, and the step they open in. */
export const structures = [
  { work: "ku-uturn", opens: stepIndex("uturn") },
  { work: "mosamiyat-flyover", opens: stepIndex("mosamiyat"), at: at("Mosamiyat"), length: 460 },
  { work: "safoora-flyover", opens: stepIndex("now"), at: at("Safoora Chowrangi"), length: 520 },
];
/** Older flyovers that carry University Road itself, from OpenStreetMap. */
export const flyovers: { span: [number, number]; sides: ("east" | "west")[] }[] = [
  { span: [7280, 8041], sides: ["east", "west"] },
  { span: [9883, 10296], sides: ["west"] },
];
/** Indicative places for stations. No report lists them. */
export const stations = landmarks
  .map((l) => l.at)
  .filter((s) => s > 1000 && s < corridorEnd)
  .map((s) => s + 90);

/** Length of road rebuilt and open to traffic at a step, in kilometres, averaged over the two sides. */
export const rebuilt = (step: number) =>
  segments.reduce((sum, g) => {
    const open = [g.east, g.west].filter((side) => stateAt(side, step) === "new").length;
    return sum + (open / 2) * (g.span[1] - g.span[0]);
  }, 0) / 1000;
/** Kilometres of the 2.7 km water main reported laid and tested. */
export const mainTested = (step: number) =>
  steps[step].planned ? 2.7 : step >= stepIndex("tested") ? 1.4 : 0;
export const mainLength = 2.7;
