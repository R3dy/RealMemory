# Does RealMemory make agents better?

**Yes.** Two rounds, two projects, 1,152 agent sessions. Share of held-out
checks a fresh agent got right on its first try:

| | No retention | Previous release | Current | Current against no retention |
|---|---|---|---|---|
| Round 1 (parcels) | 0% | 54% | 59% | +59 points, p = 0.008, 8 of 8 brains |
| Round 2 (festival) | 0% | 61% | 71% | +71 points, p = 0.008, 8 of 8 brains |

"Current" in round 1 is the code before the `get_context` fix. What this does
**not** show:

- **That this release beats the previous one overall.** That was a primary
  hypothesis of round 2 and it missed: 57% against 73%, +16 points,
  p = 0.14. The one difference that did show is on rules that changed (48%
  against 79%, p = 0.016), a secondary test that found nothing in round 1.
- **That it beats other ways to keep notes**, such as a notes file in the
  repository. Not tested.
- **Other models, real projects or long time spans.** One small model
  (`claude-haiku-5-5`), invented rules, brains of about 60 memories, all within
  hours. Decay over months is covered by unit tests only.

A controlled experiment with real agents. A coding agent joins a project with
eight house rules that are written down nowhere it can look. It only finds out
about a rule when a reviewer rejects its work. Every session is a new process
with a fresh checkout, so RealMemory is the only thing that can carry a rule
from one session to the next. Does the next agent get it right the first time?

## Protocol (committed before the run)

**A replicate** is one brain living through 24 sessions:

1. *Train*, 8 sessions. Each of the 8 rules comes up about twice. After the
   first attempt the agent gets CI output and a reviewer's comment, and fixes
   it. Nobody tells it to remember anything beyond the instruction files
   RealMemory's own onboarding writes.
2. *Test*, 8 held-out tasks: new functions, new domains, new rule pairs, no
   feedback. Each runs on its own copy of the trained brain.
3. *Change*, 3 sessions. The reviewer announces that three rules changed.
4. *Test changed*, 5 more held-out tasks, needing changed and untouched rules.

**Arms.** Same model, prompts, tools, instruction files, tasks and feedback:

| Arm | Difference |
|---|---|
| `amnesia` | The current version, with its memory put back to the starting state before every session. It can store and recall within a session; it just keeps nothing. |
| `before` | The previous release (`origin/main` at `06c79ba`). |
| `after` | The current version. |

Every brain starts with the same 38 ordinary project notes, so recall has to
find the right thing. None states a rule.

**Grading** runs the agent's function in a separate process and compares its
return value. No model judges anything. The score is *first try*: before any
feedback.

**Hypotheses.** The unit is the replicate (8 per arm), tested with an exact
two-sided sign-flip test, alpha 0.05.

- **H1 learning**: on held-out tasks `after` follows more rules than `amnesia`.
- **H2 improving**: in training, the gain from the first to the second time a
  rule comes up is larger in `after` than in `amnesia`.
- **H3 changing its mind**: on changed rules, `after` beats `before`.
- **H4 not forgetting**: after the change, `after` still beats `amnesia` on the
  rules that did not change.

**It fails if** H1 or H2 is not significant, or the H1 gain is under 30
percentage points. H3 failing means the fixes to corrections do not matter to
agents in practice, and that gets reported too.

A pilot (4 sessions in `amnesia` and `after`, not counted) checked that the
pipeline runs. Sessions that crash are retried, at most twice, and listed in
`retries.jsonl`.

## Round 1 result, and what it changed

Full numbers: [results/round1.txt](results/round1.txt). H1, H2 and H4 held:
held-out rules followed first try went from 0% to 59%. H3 did not: 44% before
the correction fixes, 50% after, p = 0.70.

`diagnose.mjs` showed why 41% were still missed. No lesson was missing from
the brain, but more than half of the misses were lessons `get_context` never
showed, because a correction only surfaced when it resembled the task. It now
lists the corrections in force first, whatever the task is.

## Round 2 protocol (committed before the run)

That fix came from reading round 1, so round 1 tasks cannot test it. Round 2
is a different project (`festival.mjs`) with eight different rules, one of them
the opposite of a round 1 rule, and tasks that were never run before this
commit. `check-suite.mjs` shows that rule-following solutions pass every
held-out check and natural first guesses fail every one. Everything else is as
in round 1, including the arms: `before` is still the previous release.

Primary hypotheses, Holm-corrected across the three:

- **H1 learning**: `after` beats `amnesia` on held-out tasks, by at least 30
  percentage points.
- **H2 improving**: the gain from the first to the second time a rule comes up
  is larger in `after` than in `amnesia`.
- **H5 the release helps**: over all held-out checks (test and test changed),
  `after` beats `before`.

Secondary: H3 and H4 as in round 1. If H5 fails, this release's claim to teach
agents better than the last one is withdrawn, whatever the development runs
said.

### Deviation, recorded before any round 2 outcome was looked at

A network outage hit the change phase: 7 of its sessions never reached the
model, so those brains were never told about a rule change. The run was stopped.
All 192 training and 192 test sessions had finished without a broken one and
stand. The change phase and everything after it (68 sessions) was discarded in
**every** arm and replicate, broken or not, and rerun from the saved trained
brains. The discarded sessions are in `results/round2-discarded.jsonl`. The
runner now waits out an outage. The product code did not change.

## Round 2 result

Full numbers: [results/round2.txt](results/round2.txt).

| | Result | |
|---|---|---|
| H1 learning (primary) | 0% to 71%, 95% interval +51 to +90 points, p = 0.0078 (Holm 0.023) | held |
| H2 improving (primary) | 0% the first time a rule comes up, 48% the second; without retention 0% and 0%; p = 0.0078 (Holm 0.023) | held |
| H5 beats the previous release (primary) | 57% to 73%, interval -6 to +36 points, p = 0.14 | **missed** |
| H3 changing its mind | 48% to 79%, p = 0.016 | held |
| H4 not forgetting | 0% to 72%, p = 0.0078 | held |

So the claim that this release teaches agents better than the last one is
withdrawn as promised, until a larger run shows it. What the `get_context` fix
did do is visible in the diagnosis: misses where the lesson was stored but never
shown went from 42 (previous release) to 2. Nearly every remaining miss is a
lesson the agent was shown and did not apply.

## Run it

```bash
git worktree add ../rm-before 06c79ba && (cd ../rm-before && npm ci)
npx tsup
node bench/learning/run.mjs --suite festival --out /tmp/learning --before ../rm-before --reps 8
node bench/learning/analyze.mjs /tmp/learning/sessions.jsonl
node bench/learning/diagnose.mjs /tmp/learning   # where lessons get lost
```

Needs the `claude` CLI, signed in. It never touches your own brain: every
session gets its own service, port and `REALMEMORY_HOME`.
