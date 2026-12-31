/** What each page's picture shows. Kept free of three.js, so pages can use it without loading it. */

/** 0 what happened, 1 what is true, 2 how to do things. */
export type Tone = 0 | 1 | 2;

/** The bank shows this many memories at most, the newest. */
export const BANK_MOST = 1500;

/** Memories: the bank they are kept in, one glass plate each, oldest to newest. */
export interface BankData {
  plates: { id: string; tone: Tone; strength: number; archived: boolean }[];
  /** What a search or filter found: these come forward. `null` is all. */
  lit: ReadonlySet<string> | null;
  /** The one that is taken out. */
  at: string | null;
  /** Linked to it. */
  linked: readonly string[];
}

/** Knowledge: the double helix every agent inherits. One rung per rule: when it applies, and what to do then. */
export interface HelixData {
  rungs: { id: string; stage: 'believed' | 'doubt' | 'hunch'; support: number; lesson: boolean }[];
  /** The one to bring to the middle. */
  at: string | null;
}

/** Learning: a nerve cell. A knot per mistake it learned from, a fibre into it per session that made it. */
export interface NerveData {
  knots: { id: string; times: number; sessions: number; quiet: boolean }[];
  awake: boolean;
  at: string | null;
}

/** Evaluations: a maze. Each light gets as far as the share of tasks it solved. */
export interface MazeData {
  without: number | null;
  with: number | null;
}

/** Projects: planets around the memories they share. */
export interface PlanetData {
  planets: { id: string; size: number; ringed: boolean }[];
  /** Memories without a project: the sun. */
  shared: number;
  /** A planet, or '' for the sun. */
  at: string | null;
}

/** One project: its planet, with one light on it per memory. */
export interface WorldData {
  id: string;
  lights: { id: string; tone: Tone; strength: number }[];
  ringed: boolean;
  /** 0 a cloud of dust, 1 a whole planet. */
  formed: number;
  /** Agents at work in it now, each a moon. */
  moons: number;
}

/** Agents: an agent's plug and the brain's socket. In when the agent is connected, out when it is not. */
export interface PlugData {
  /** Whose plug it is, engraved on the grip. Another name swaps the plug. */
  name: string;
  /** 0 out of the socket, 1 plugged in. Below 0: pulled out by the user. */
  reach: number;
  /** Connected: light runs through the cable. */
  live: boolean;
  /** The other agents that are connected now, each in a small port. */
  others: { id: string }[];
}

/** Settings: the switchboard. Every lever stands the way it is set now. */
export interface BoardData {
  /** The big lever: the service itself. */
  running: boolean;
  /** Changes with every answer the service gives. */
  beat: number;
  /** Up to six, in two rows of three. */
  switches: { id: string; on: boolean }[];
}

/** Activity: one beam per thing an agent did, newest in front. */
export interface BeamData {
  beams: { id: string; lane: number; size: number }[];
  /** Light up only this lane. */
  only?: number | null;
  /** The one you stand before, and the memories in it. */
  at: string | null;
  got: { id: string; tone: Tone }[];
}

/** Memory health: an hourglass, one grain per memory. */
export interface HourglassData {
  grains: { id: string; strength: number; archived: boolean; until: number }[];
  /** Days from now. */
  day: number;
  /** Light up only these. */
  lit: ReadonlySet<string> | null;
}

export interface PieceData {
  bank: BankData;
  helix: HelixData;
  nerve: NerveData;
  maze: MazeData;
  planets: PlanetData;
  world: WorldData;
  plug: PlugData;
  board: BoardData;
  beams: BeamData;
  hourglass: HourglassData;
}

export type PieceKey = keyof PieceData;

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
