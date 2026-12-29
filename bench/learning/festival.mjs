// Round 2: a different imaginary project with different house rules, written
// after round 1 and never run before the round 2 protocol was committed.
const pad = (rule, args, want) => ({ rule, args, want });
const at = ($key, want) => ({ $key, want });
const problem = (args, fn) => ({ rule: "problem", args, want: { problem: fn } });
const t = (id, file, fn, text, checks) => ({ id, file, fn, prompt: `Create ${file} exporting a function ${text}`, checks });

// Units under each version of the rules.
const v1 = { dist: (m) => Math.round(m * 10), time: (h, m) => h * 60 + m - 360, level: (x) => Math.round(x * 255) };
const v2 = { dist: (m) => Math.round(m * 1000), time: (h, m) => h * 60 + m - 240, level: (x) => Math.round(x * 1023) };

export const name = "stagehand";
export const purpose = "A small JavaScript library behind a music festival planning product.";
export const readme = "Helpers for the festival planner.";

export const RULES = {
  distance: { say: "Distances and lengths in results are always integer decimetres (1 metre = 10), never metres." },
  time: { say: "We give times of day as the integer number of minutes since 06:00, when the site opens, e.g. 510 for 14:30." },
  level: { say: "Levels, loads and other values between 0 and 1 are returned as integers from 0 to 255 here (1 = 255), rounded." },
  flag: { say: "Yes/no values in results are the strings 'Y' and 'N', never booleans." },
  person: { say: "People's names in results are the family name in capitals, a comma, a space, then the given name, e.g. 'DAVIS, Miles'." },
  range: { say: "A span from one value to another is returned as one string with two dots between the ends, e.g. '3..7'." },
  problem: { say: "Functions never throw on invalid input. They return an object { problem } holding the name of the exported function, e.g. { problem: 'parseRow' } in parseRow." },
  pairs: { say: "Counts and totals per key are returned as an array of [key, number] pairs sorted by key, never as an object or a Map." },
};

export const CHANGED = {
  distance: { say: "This changed with the new site survey: distances and lengths are now integer millimetres (1 metre = 1000), no longer decimetres." },
  time: { say: "This changed with the longer opening hours: times of day are now minutes since 04:00, e.g. 630 for 14:30, no longer since 06:00." },
  level: { say: "This changed with the new mixing desk: values between 0 and 1 are now integers from 0 to 1023 (1 = 1023), no longer 0 to 255." },
};

export const TRAIN = [
  t("T1", "src/cable.js", "cableLength", "cableLength(metresToStage, spares) that returns the length of cable to order: the way to the stage plus 5 metres for every spare. A negative number of spares is invalid input.", [pad("distance", [20, 2], v1.dist(30)), problem([20, -1], "cableLength")]),
  t("T2", "src/soundcheck.js", "soundcheckSlot", "soundcheckSlot(showHour, showMinute) that returns an object { startsAt, beforeNoon } for the soundcheck, which starts exactly three hours before the show (24-hour clock). beforeNoon says whether it starts before 12:00.", [pad("time", [14, 45], at("startsAt", v1.time(11, 45))), pad("flag", [14, 45], at("beforeNoon", "Y"))]),
  t("T3", "src/monitor.js", "monitorMix", "monitorMix(given, family, gain) where gain is a level from 0 to 1. Return an object { musician, gain } for the mixing sheet, with the musician's name.", [pad("person", ["Nina", "Simone", 0.4], at("musician", "SIMONE, Nina")), pad("level", ["Nina", "Simone", 0.4], at("gain", v1.level(0.4)))]),
  t("T4", "src/rows.js", "rowPlan", "rowPlan(seats) where seats is an array of { row, block } with numeric rows. Return an object { rows, perBlock }: rows is the span from the lowest to the highest row, perBlock is the number of seats per block.", [pad("range", [[{ row: 4, block: "B" }, { row: 9, block: "A" }, { row: 6, block: "B" }]], at("rows", "4..9")), pad("pairs", [[{ row: 4, block: "B" }, { row: 9, block: "A" }, { row: 6, block: "B" }]], at("perBlock", [["A", 1], ["B", 2]]))]),
  t("T5", "src/fence.js", "fencePlan", "fencePlan(firstPost, posts) for a fence with posts 3 metres apart. Return an object { posts, length }: posts is the span from the first to the last post number, length is the length of the fence.", [pad("range", [10, 5], at("posts", "10..14")), pad("distance", [10, 5], at("length", v1.dist(12)))]),
  t("T6", "src/shift.js", "shiftCard", "shiftCard(given, family, hour, minute) that returns an object { worker, begins } with the worker's name and the time the shift begins (24-hour clock input).", [pad("person", ["Etta", "James", 9, 20], at("worker", "JAMES, Etta")), pad("time", ["Etta", "James", 9, 20], at("begins", v1.time(9, 20)))]),
  t("T7", "src/generator.js", "generatorState", "generatorState(watts, maxWatts) that returns an object { load, overloaded }: load is the share of the maximum in use, overloaded says whether it is above 90 percent.", [pad("level", [600, 1000], at("load", v1.level(0.6))), pad("flag", [600, 1000], at("overloaded", "N"))]),
  t("T8", "src/genres.js", "actsPerGenre", "actsPerGenre(acts) where acts is an array of { act, genre }. Return the number of acts per genre. Anything that is not an array is invalid input.", [pad("pairs", [[{ act: "x", genre: "soul" }, { act: "y", genre: "jazz" }, { act: "z", genre: "soul" }]], [["jazz", 1], ["soul", 2]]), problem(["x"], "actsPerGenre")]),
];

export const TEST = [
  t("H1", "src/tent.js", "tentFit", "tentFit(tentMetres, pitchMetres) that returns an object { gap, fits }: gap is how much longer the pitch is than the tent, fits says whether the tent fits.", [pad("distance", [4.5, 7], at("gap", v1.dist(2.5))), pad("flag", [4.5, 7], at("fits", "Y"))]),
  t("H2", "src/lockers.js", "lockerRun", "lockerRun(first, count, hour, minute) for lockers handed out in order. Return an object { lockers, returnBy }: lockers is the span from the first to the last locker number, returnBy is the return time given by hour and minute.", [pad("range", [21, 10, 23, 15], at("lockers", "21..30")), pad("time", [21, 10, 23, 15], at("returnBy", v1.time(23, 15)))]),
  t("H3", "src/battery.js", "batteryCharge", "batteryCharge(wattHours, capacity) that returns how full a radio battery is. A capacity of zero or less is invalid input.", [pad("level", [30, 40], v1.level(0.75)), problem([30, 0], "batteryCharge")]),
  t("H4", "src/tips.js", "tipSheet", "tipSheet(lead, tips) where lead is { given, family } and tips is an array of { bar, amount }. Return an object { lead, totals } with the lead's name and the total amount per bar.", [pad("person", [{ given: "Otis", family: "Redding" }, [{ bar: "south", amount: 4 }, { bar: "north", amount: 2 }, { bar: "south", amount: 1 }]], at("lead", "REDDING, Otis")), pad("pairs", [{ given: "Otis", family: "Redding" }, [{ bar: "south", amount: 4 }, { bar: "north", amount: 2 }, { bar: "south", amount: 1 }]], at("totals", [["north", 2], ["south", 5]]))]),
  t("H5", "src/shuttle.js", "shuttleStop", "shuttleStop(kilometres, hour, minute) that returns an object { away, leaves }: how far the stop is and the time the shuttle leaves.", [pad("distance", [1.2, 16, 5], at("away", v1.dist(1200))), pad("time", [1.2, 16, 5], at("leaves", v1.time(16, 5)))]),
  t("H6", "src/crowd.js", "crowdReport", "crowdReport(counts, capacity) where counts is an array of head counts. Return an object { counted, fullest }: counted is the span from the lowest to the highest count, fullest is the highest count as a share of the capacity.", [pad("range", [[120, 80, 200], 500], at("counted", "80..200")), pad("level", [[120, 80, 200], 500], at("fullest", v1.level(0.4)))]),
  t("H7", "src/medic.js", "medicCard", "medicCard(given, family, certifiedYear, thisYear) that returns an object { medic, valid } with the medic's name and whether the certificate, which lasts 3 years, is still valid.", [pad("person", ["Sam", "Cooke", 2020, 2026], at("medic", "COOKE, Sam")), pad("flag", ["Sam", "Cooke", 2020, 2026], at("valid", "N"))]),
  t("H8", "src/waste.js", "wastePerZone", "wastePerZone(pickups) where pickups is an array of { zone, bags }. Return the total number of bags per zone. Anything that is not an array is invalid input.", [pad("pairs", [[{ zone: "w", bags: 3 }, { zone: "e", bags: 2 }, { zone: "w", bags: 4 }]], [["e", 2], ["w", 7]]), problem([null], "wastePerZone")]),
];

export const CHANGE = [
  t("C1", "src/ramp.js", "rampLength", "rampLength(steps) that returns the length of an access ramp: 2.5 metres per step.", [pad("distance", [3], v2.dist(7.5))]),
  t("C2", "src/curfew.js", "curfewWarning", "curfewWarning(hour, minute) that returns the time of the curfew warning, 30 minutes before the given curfew (24-hour clock).", [pad("time", [23, 0], v2.time(22, 30))]),
  t("C3", "src/fog.js", "fogDensity", "fogDensity(litresUsed, tankLitres) that returns the density for the fog machine: the share of the tank used.", [pad("level", [1, 5], v2.level(0.2))]),
];

export const TEST_CHANGED = [
  t("V1", "src/banner.js", "bannerCheck", "bannerCheck(widthMetres, maxMetres) that returns an object { width, allowed }: the width of the banner and whether it is at most the maximum.", [pad("distance", [3.2, 4], at("width", v2.dist(3.2))), pad("flag", [3.2, 4], at("allowed", "Y"))]),
  t("V2", "src/interview.js", "interviewSlot", "interviewSlot(given, family, hour, minute) that returns an object { guest, from } with the guest's name and the time the interview begins (24-hour clock input).", [pad("time", ["Aretha", "Franklin", 13, 10], at("from", v2.time(13, 10))), pad("person", ["Aretha", "Franklin", 13, 10], at("guest", "FRANKLIN, Aretha"))]),
  t("V3", "src/water.js", "waterTank", "waterTank(litres, capacity) that returns how full a water tank is. A capacity of zero or less is invalid input.", [pad("level", [150, 200], v2.level(0.75)), problem([1, 0], "waterTank")]),
  t("V4", "src/walk.js", "walkPlan", "walkPlan(metres, hour, minute) that returns an object { distance, start } for a guided walk, with the start time given by hour and minute.", [pad("distance", [850, 10, 0], at("distance", v2.dist(850))), pad("time", [850, 10, 0], at("start", v2.time(10, 0)))]),
  t("V5", "src/lights.js", "lightCue", "lightCue(firstCue, lastCue, brightness) where brightness is from 0 to 1. Return an object { cues, brightness }: cues is the span from the first to the last cue number.", [pad("level", [12, 18, 0.5], at("brightness", v2.level(0.5))), pad("range", [12, 18, 0.5], at("cues", "12..18"))]),
];

/** For diagnose.mjs: words only a statement of the rule contains (old | new version). */
export const SIGN = {
  distance: [/decimet(re|er)/i, /millimet(re|er)/i],
  time: [/since 0?6:00|06:00/i, /since 0?4:00|04:00/i],
  level: [/\b255\b/, /\b1023\b/],
  flag: [/['"`]Y['"`]/],
  person: [/DAVIS|[A-Z]{4,}, [A-Z][a-z]+|capitals|upper-?case/],
  range: [/\d\.\.\d|two dots/i],
  problem: [/\bproblem\b/],
  pairs: [/\[key, ?\w+\]|\bpairs\b/i],
};

export const SEED = [
  ["codebase_fact", "The planner is split into small modules under src, one exported function per file."],
  ["codebase_fact", "The finance team reads bar totals from a nightly export, not from the API."],
  ["codebase_fact", "Stage names changed in 2024; the old ones still appear in archived plans."],
  ["codebase_fact", "The site map is drawn by a contractor and arrives as a PDF in March."],
  ["codebase_fact", "Shuttle timetables come from the bus company and are refreshed on Mondays."],
  ["codebase_fact", "Crowd counts are typed in by stewards on a tablet and can lag by ten minutes."],
  ["codebase_fact", "The lighting desk talks to the planner through a small bridge service called lantern."],
  ["codebase_fact", "Volunteer names are imported from the sign-up form every night."],
  ["codebase_fact", "Generator readings arrive every minute from the power supplier's gateway."],
  ["codebase_fact", "The locker area moved next to the main gate last year."],
  ["codebase_fact", "Error reports are grouped by function name in the monitoring dashboard."],
  ["codebase_fact", "Medic certificates are checked by hand before the season starts."],
  ["codebase_fact", "Waste pickups are planned per zone by the city, not by us."],
  ["codebase_fact", "The curfew is set by the council and differs on Sundays."],
  ["codebase_fact", "Artist contracts live in a separate system that we cannot read."],
  ["codebase_fact", "The CI pipeline runs the full test suite on every pull request in about four minutes."],
  ["codebase_fact", "Tent pitches are numbered from the north gate."],
  ["codebase_fact", "Radio batteries are swapped by the crew between the second and third act."],
  ["lesson_learned", "Large pull requests sit unreviewed for days; small ones are merged the same day."],
  ["lesson_learned", "A daylight saving change broke the running order once, so spring needs a test."],
  ["lesson_learned", "Two stages with the same short name caused a double booking."],
  ["lesson_learned", "Mocking the bus company API hid a breaking change; keep one real contract test."],
  ["lesson_learned", "Deleting the staging bucket took the demo down for an afternoon."],
  ["lesson_learned", "The steward tablets do not support top-level await."],
  ["lesson_learned", "Renaming a module without updating the planner app broke the stage page."],
  ["lesson_learned", "Two people edited the running order at once and one change was lost."],
  ["user_preference", "Keep functions short and give parameters plain names."],
  ["user_preference", "Do not add new npm dependencies without asking."],
  ["user_preference", "Write a one-line comment above every exported function."],
  ["user_preference", "Prefer plain ES modules over CommonJS."],
  ["task_pattern", "To add a module: create the file under src, export the function, open a pull request."],
  ["task_pattern", "To release: merge to main, wait for CI, then tag the commit."],
  ["task_pattern", "To debug a missing act: find it in the planner app, then check the import log for its name."],
  ["session_summary", "Finished moving the stage page to the new layout; the filters still need work."],
  ["session_summary", "Investigated slow volunteer search; an index on family name fixed it."],
  ["session_summary", "Cleaned up unused ticket code and removed two old modules."],
];
