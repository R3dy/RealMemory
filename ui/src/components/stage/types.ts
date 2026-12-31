/** What each page's picture shows. Kept free of three.js, so pages can use it without loading it. */

/** 0 what happened, 1 what is true, 2 how to do things. */
export type Tone = 0 | 1 | 2;

/** Memories: a double helix, one rung per memory, oldest to newest. */
export interface HelixData {
  rungs: { id: string; tone: Tone; strength: number; archived: boolean }[];
  /** Light up only these. `null` is all. */
  lit: ReadonlySet<string> | null;
  /** The one to bring to the middle. */
  at: string | null;
  /** Linked to it. */
  linked: readonly string[];
}

/** Learning: a tree. Leaves are the sessions it read, fruits the mistakes it learned from. */
export interface TreeData {
  leaves: number;
  fruits: { id: string; size: number }[];
  /** Lessons that went quiet lie on the ground. */
  fallen: { id: string; size: number }[];
  awake: boolean;
  at: string | null;
}

/** Knowledge: crystals that grow out of the memories. */
export interface CrystalData {
  rules: { id: string; stage: 'believed' | 'doubt' | 'hunch'; support: number; lesson: boolean }[];
  /** Every active memory is a shard of the ground. */
  ground: { id: string; tone: Tone; strength: number }[];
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

/** Connect: a plug on its way into the brain's socket. */
export interface PlugData {
  /** 0 far away, 1 plugged in. */
  reach: number;
  /** The brain heard from the agent. */
  live: boolean;
  /** Other agents that are connected now. */
  others: number;
}

/** Settings: the machine room. */
export interface GyroData {
  running: boolean;
  /** Changes with every answer the service gives. */
  beat: number;
}

/** Activity: one beam per thing an agent did, newest in front. */
export interface BeamData {
  beams: { id: string; lane: number; size: number }[];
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
  helix: HelixData;
  tree: TreeData;
  crystals: CrystalData;
  maze: MazeData;
  planets: PlanetData;
  world: WorldData;
  plug: PlugData;
  gyro: GyroData;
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
