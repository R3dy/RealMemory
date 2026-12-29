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
| OpenCode, April to November | about 67,000 | about 4,900 | In reserve. Read only if the Codex run fails and the core changes. |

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
4. A **warning** is one lesson shown before one action. It is right when that
   same action then fails from the cause the lesson describes. It is wrong when
   the action works, or fails from something else. A failure that the log
   reports as a success but whose output shows the lesson's own error counts as
   right here, and is reported separately. It never adds to the repeat failures.
5. No repeat failure is taken out afterwards for being hard to avoid.

## Pass mark

| Check | Must reach |
|---|---|
| Repeat failures warned about in time | A third on each: 36 of 107 (Claude Code), 64 of 191 (Codex) |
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
