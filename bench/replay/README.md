# Does the brain learn from failures nobody reports?

A replay of real agent session logs through the learning core, in time order.
At each action the core may warn, knowing only what earlier sessions went
through. Then it sees how the action turned out and may learn from it.

This file and `referee.mjs` were committed before the learning core existed.
The logs are private and stay on the machine they came from. Only counts are
published here.

## The logs

| Set | Actions | Failures | Use |
|---|---|---|---|
| Claude Code, two weeks | 20,833 | 409 | Studied before. Used to build the core. |
| Codex, eleven busy days | 58,844 | 2,274 | Unseen. Only counts were read before the core was frozen. Run once. |
| OpenCode, April to November | about 67,000 | about 4,900 | In reserve. Read only if the Codex run fails and the core changes. Shell commands only. |

Actions are de-duplicated by tool call id, because resumed sessions copy
history. A subagent counts as part of the session that started it. A hook that
blocks a command, or a person who declines one, is not a failure.

## Rules

1. Actions run in time order. A lesson can be used from two minutes after the
   action that taught it ended.
2. Only a lesson learned in a *different* session counts. What a session could
   remember by itself earns nothing.
3. A **repeat failure** is a failure whose cause had already hit two other
   sessions. For the Claude Code logs the causes are the seven found by hand
   (`STUDIED_CAUSES`). For unseen logs the cause is the first line that reads
   like an error, with paths, hashes and numbers masked (`errorLine`).
   Changed after the Codex run and before any OpenCode log was read: test
   results and printed code are passed over, and a missing file only repeats the
   same file name (`namedErrorLine`). This makes the test easier. It was done
   because the old rule mostly counted files that no lesson could know about.
4. A **warning** is one lesson shown before one action. It is right when that
   same action then fails from the cause the lesson describes. It is wrong when
   the action works, or fails from something else. A failure that the log
   reports as a success but whose output shows the lesson's own error counts as
   right here, and is reported separately. It never adds to the repeat failures.
   Counts alone, read before the OpenCode run, showed that one cause in 8
   sessions makes up 1,295 of its 1,911 repeats. The rule and the pass mark stay.
   A second number is reported next to them: each cause once per conversation,
   its first failure there, because a warning is given once
   (`firstInConversation`).
5. No repeat failure is taken out afterwards for being hard to avoid.

## Pass mark

| Check | Must reach |
|---|---|
| Repeat failures warned about in time | A third on each: 36 of 107 (Claude Code), 64 of 191 (Codex), a third of whatever the changed rule counts (OpenCode) |
| Warnings that were right | At least half |
| Kept lessons, each judged by hand | 80% useful, at least half with the right fix, at most 10% with a wrong one |
| Failure spotting, 200 results checked by hand | 90% right |
| Secrets stored, or project-only lessons shown in another project | Zero |

**Useful** means that someone who never saw the failure would know what goes
wrong, when, and either what to do instead or that the fix is not known. A
**wrong fix** is one that would not have avoided the failure.

**Before this work** the shipped code warned before 2 failures and 47 successes
on the Claude Code logs. On the Codex logs it warned before 1,556 failures and
33,456 successes, and none of those lessons came from another session.

## What a pass does not show

That an agent acts on the warning. That needs real agents (see
`bench/learning`).

## Letting the brain ask

Agreed after the OpenCode run: when a failure repeats and the brain cannot
explain it, it asks the agent that just had it what goes wrong, when, and what
works. The answer only becomes a lesson when its condition fits what was seen.

The agents in the logs are gone, so the replay needs a stand-in. These rules
were written down before any question was answered:

1. A question comes up when the same conversation does something again within an
   hour, after it has got past the failure. Its answer counts from two minutes
   later. At most one question per conversation in 20 minutes.
2. The stand-in sees the masked command, the error, and up to six steps the
   agent took next. Nothing from later, and no score.
3. All answers are given before the first scored run. When the brain turns one
   down, the stand-in may answer once more, seeing only the brain's reason. No
   answer is changed afterwards.
4. Results are also reported with only a third of the questions delivered. In
   the Claude Code logs since RealMemory was connected, 23 of 68 failures were
   followed by a call to it from the same conversation within an hour. Without
   hooks, that is how many agents it can reach.
5. All three sets have been studied, and the stand-in has seen lessons from
   them. **This can show progress or failure, not a pass.** The pass mark above
   is unchanged and needs new sessions.

    ASK=<private folder> DELIVERED=0.34 node bench/replay/run.mjs <actions.jsonl> named

## Results so far

**The unseen OpenCode run failed too.** It ran once, with the core frozen at
`3fcfccd`, after the changes that followed the Codex run below.

| Check | Must reach | OpenCode (unseen) |
|---|---|---|
| Repeat failures warned about | a third | **171 of 1,911 (9%)** |
| The same, once per conversation | reported only | 153 of 492 (31%) |
| Warnings that were right | half | 304 of 436 (70%) |
| Kept lessons judged useful | 80% | **39 of 61 (64%)** |
| With the right fix, with a wrong one | half, at most 10% | **12 (20%), 7 (11%)** |
| Failure spotting | 90% | 195 of 203 (96%) |
| Secrets in lessons or warnings | 0 | 0 |
| Lessons shown in the wrong project | 0 | **7** |

What it shows:

- **Noticing carries over to logs nobody studied. Explaining does not.** Of the
  339 missed failures (once per conversation), 241 were known to the core, but it
  had not worked out when they happen: 97 had no lesson yet although two sessions
  had hit them, 100 had a lesson that did not match the command, and 44 had one
  that had gone quiet. Counting what failing and working commands share finds a
  missing option. It cannot find "the answer is a list, so ask for `.[]`".
- One agent ran the same few git commands 1,287 times in four hours in a folder
  that is no repository. That is two thirds of all repeats.
- About 50 of the 203 results checked by hand come from that loop. Without them
  the share is 95%.

Fixed afterwards, each with a test: lessons whose condition was seen in one
project but whose error was seen in two were shown everywhere (now 0 of 431
warnings), and `..._KEY=` settings with a word-like value were not masked. The
three values this found in the private copy were placeholders. Replayed again:
152 of 492, so these fixes do not change the result.

With all three sets now studied, the next unseen test needs new sessions.

| After the changes, studied logs | Claude Code | Codex (changed rule) |
|---|---|---|
| Repeat failures warned about | 49 of 107 | 49 of 76 |
| Warnings that were right | 136 of 155 (88%) | 335 of 407 (82%) |
| Lessons shown in the wrong project | 0 | 0 |

### The Codex run before it

**The unseen Codex run failed.** It ran once, with the core frozen at `8ccd335`.

| Check | Claude Code (studied) | Codex (unseen) |
|---|---|---|
| Repeat failures warned about | 48 of 107 | **12 of 210** |
| Warnings that were right | 134 of 153 | **150 of 338** |
| Lessons kept | 12 | 46, 25 of them gone quiet |
| Lessons shown in the wrong project | 0 | **2** |
| Time to replay | 7 s | 484 s |

The masked logs gave 210 repeats on Codex, against 191 when they were first
counted.

Two things were wrong:

- **The core.** It misread every Codex folder (written as `file:///...`), took
  names the agent made up to type less for a cause, and kept empty lessons about
  files that were not there.
- **Rule 3 for unseen logs.** It masks paths, so any missing file repeats any
  other. Of the 210, 133 were "some file was not there", with 102 different
  names. 46 more were test results, test titles or printed code. Only 31 were
  mistakes of another kind. The rule stays as it was for the numbers here.

After fixing the core, both sets replayed again. Codex is now studied too, so
this shows progress, not a pass.

| Check | Claude Code | Codex |
|---|---|---|
| Repeat failures warned about | 49 of 107 | 17 of 210 |
| Warnings that were right | 136 of 155 (88%) | 175 of 243 (72%) |
| Lessons kept, judged useful | 12 of 13 | 13 of 17 |
| With the right fix, with a wrong one | 10, 1 | 11, 1 |
| Lessons shown in the wrong project | 0 | 0 |
| Time to replay, slowest advice | 8 s, 4 ms | 25 s, 5 ms |

Of the 68 wrong Codex warnings, 25 were about a command that does fail but had
thrown its own error away (`2>/dev/null`), so the log cannot show it. They count
as wrong.

Failure spotting: 186 of 200 results judged right (93%), half of them called
failures and half not, taken at fixed intervals from both sets. An independent
scan found no secret in any lesson or warning.
