# Does RealMemory make agents better?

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

## Run it

```bash
git worktree add ../rm-before 06c79ba && (cd ../rm-before && npm ci)
npx tsup
node bench/learning/run.mjs --out /tmp/learning --before ../rm-before --reps 8
node bench/learning/analyze.mjs /tmp/learning/sessions.jsonl
```

Needs the `claude` CLI, signed in. It never touches your own brain: every
session gets its own service, port and `REALMEMORY_HOME`.
