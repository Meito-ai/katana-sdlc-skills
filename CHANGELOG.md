# katana-sdlc-skills

## 0.25.1

### Patch Changes

- [#187](https://github.com/Meito-ai/katana-sdlc-skills/pull/187) - `intake` answers local questions directly, and planning starts from what it already found.
  
  - A clear question the repository can answer gets a cited answer with no tracker setup, tracker call or readiness check. Questions about the tracker and reports of broken behaviour keep their paths.
  - `build-up-spec` and `bug-intake` reuse the sources, area notes, workspace and duplicate search `intake` hands over. They refresh only what a changed request, target or source put out of date.
  - Both run a fresh duplicate search right before publishing, and show a new match before creating an issue.

- [#184](https://github.com/Meito-ai/katana-sdlc-skills/pull/184) - `open-pr` now finds and resolves conflicts between a PR and its base branch.
  
  - It checks for conflicts before every push, and merges the base forward when there are any. It never rebases or force-pushes.
  - It reads the merge state on every poll of the watch, so a conflicted PR that runs no CI no longer looks like one waiting for checks.
  - When nobody has decided which side of a conflict wins, it pushes nothing and reports the files, both sides and the decision needed.
  - A PR that conflicts with its base is never reported as a success.

- [#186](https://github.com/Meito-ai/katana-sdlc-skills/pull/186) - `setup-katana-skills` now asks what you want to do: **Plan work**, **Build an issue**, **Full workflow** or individual skills. It lists the Katana and upstream skills behind each choice before it installs them.
  
  - **Plan work** leaves out the delivery skills. `intake` no longer brings `implement-issue` with it: pick **Full workflow** to get both.
  - When you ask to implement an issue without the delivery skills, Katana says how to add them and leaves the issue and your code alone. Rerun `/setup-katana-skills` and pick **Build an issue**.
  - `wsjf` scoring starts off on a new installation. Select it during setup to turn it on.
  - An upgrade keeps the current skills you installed, your scoring choice and the scores on your tickets.

## 0.25.0

### Minor Changes

- [#180](https://github.com/Meito-ai/katana-sdlc-skills/pull/180) - `branch-shutdown` deletes a branch only on evidence that its work is on the default branch, and runs in PowerShell 7 as well as Bash. A check that fails gives no verdict, and an open PR always stops the deletion. A merged PR counts only if it merged the branch's current tip into the default branch, and the remote branch is deleted only while it is still at the commit that was checked.

- [#180](https://github.com/Meito-ai/katana-sdlc-skills/pull/180) - `bare-clone-workflow` no longer needs Bash: its commands are plain `git` (2.31 or later) and Node.js 20, the same in PowerShell 7, Bash and Zsh.
  
  - Start a clone with `node <skill-dir>/scripts/bare-clone-init.mjs`. It replaces `bare-clone-init.sh`, so update any command of yours that calls the old name; the arguments are the same. Running it again finishes an interrupted clone, and the first worktree now tracks its remote branch.
  - Converting a clone in place keeps the original files in `.bare-conversion/` until you confirm the new worktree works. A new session can continue or roll back an interrupted conversion, and it stops at files somebody changed in the meantime. A clone with submodules or linked worktrees is refused: make a fresh bare clone instead.
  - Removing a worktree first lists everything it would delete, and needs your yes for exactly that.

- [#183](https://github.com/Meito-ai/katana-sdlc-skills/pull/183) - `visual-pr`'s reminder hook now also follows pushes and new PRs from the PowerShell tool, and starts without a shell. Rerun `/setup-katana-skills` to update the entry in `.claude/settings.json`; your other hooks and options stay.
  
  - A command that only mentions a push, such as a commit message, no longer gets a reminder.
  - The script accepts its content as a file (`--input <file>`).
  - It keeps the CRLF line endings of the description it edits, as `wsjf` does for a ticket.

### Patch Changes

- [#180](https://github.com/Meito-ai/katana-sdlc-skills/pull/180) - `setup-katana-skills`, `setup-factory-repo`, `clone-code-repos` and `resolve-workspace` now read worktree paths with spaces correctly and treat `C:\` and `\\server` remotes as local paths. A repository git cannot read is reported as such instead of as missing.

- [#183](https://github.com/Meito-ai/katana-sdlc-skills/pull/183) - `clone-code-repos` repairs the worktrees of a bare-clone container that it moved. Before, `git worktree repair` reported success and left every worktree broken.

- [#183](https://github.com/Meito-ai/katana-sdlc-skills/pull/183) - `setup-katana-skills` and every other skill now run on native Windows in PowerShell 7 as they do in Bash and Zsh. [Platform support](https://github.com/Meito-ai/katana-sdlc-skills/blob/main/docs/platforms.md) lists the requirements, what was checked for each skill, and the limits.
  
  - Setup first checks the shell and the programs it needs, names what is missing, and settles an interrupted worktree conversion before anything else.
  - What it writes to the repo works on every teammate's system. A rerun with the same choices changes no file.

- [#183](https://github.com/Meito-ai/katana-sdlc-skills/pull/183) - `paas-pulumi-infra-setup` writes a runbook whose local commands work in Bash, Zsh and PowerShell 7, and says which ones run on the servers. The Pulumi MCP entry starts through Node.js instead of `sh`, and no longer writes your token to a file. To use an existing entry on Windows, replace it with the new template.

- [#182](https://github.com/Meito-ai/katana-sdlc-skills/pull/182) - `ux-design` is now available as an optional design skill to shape UX flows, critique proposals in a separate pass (including zero-write `/ux-design review`), obtain explicit Product Designer approval for an exact revision and destinations, and publish engineering handoffs under `## Sources` (linking only affected UI slices while leaving `needs-ui-design` removal to the designer).
  
  - Requires APM `>= 0.39.4` to opt in; run `/setup-katana-skills` and select `ux-design` (teams that do not select it keep the existing manual UX workflow with no action required).
  - `build-up-spec` now offers four UX paths (no UX needed, already approved, design now, or defer to a PD) independently of technical design whenever `ux-design` is installed, keeping `needs-ui-design` and `needs-tech-design` independent.
  - `implement-issue` now rechecks remaining gates after a designer clears `needs-ui-design`, verifies affected UI behavior against the approved UX handoff revision, and reports verification gaps.

## 0.24.0

### Minor Changes

- [#177](https://github.com/Meito-ai/katana-sdlc-skills/pull/177) - `build-up-spec` now recommends vertical slicing, horizontal slicing or no slicing in the last interview round, and records your choice on the epic, for example `Slicing: vertical, balanced`. It makes an item one ticket when it has a single valuable outcome, whatever its size, and an epic when it has more.
  - `check-ready` no longer reports a small epic without that line as ready. It names the missing strategy, and `intake` routes the epic to `slice-spec`. To build an existing epic whole, add `Slicing: none` to its card.

- [#177](https://github.com/Meito-ai/katana-sdlc-skills/pull/177) - `slice-spec` now cuts an epic into the fewest slices worth releasing alone, or by architecture, instead of into tickets sized for one agent session.
  - Pick `vertical, balanced` (the default), `vertical, coarse` (one slice per business capability) or `horizontal` (one ticket per repo, app or service). `fine` and the maximum number of new tickets are gone.
  - A breakdown of one slice creates no ticket: it offers to build the epic whole instead.
  - More than seven slices come with an explanation of why they are worth their overhead.

### Patch Changes

- [#177](https://github.com/Meito-ai/katana-sdlc-skills/pull/177) - `slice-spec` can now change the strategy of an epic that already has tickets. It keeps started and finished tickets, lists the unstarted ones it would replace, and after your approval publishes the new tickets before it closes the old ones with a link. A rerun finishes a change that stopped partway.
  - When such an epic is changed to `Slicing: none`, `implement-issue` builds only the requirements its remaining tickets do not cover.

- [#179](https://github.com/Meito-ai/katana-sdlc-skills/pull/179) - `implement-issue` and `open-pr` now cut what a change doesn't need before its PR is ready. A fresh reviewer asks what can go from the code, tests and docs while every criterion still holds, and the PR says what went. `open-pr` runs this pass on a branch that has no result yet, so it can commit cuts before it opens the PR.

- [#177](https://github.com/Meito-ai/katana-sdlc-skills/pull/177) - `slice-spec` now plans feature toggles when setup recorded a toggle solution or the spec names a toggle. The epic gets a rollout plan with what each toggle covers, which slices are released together and when the toggle is removed, and each ticket behind a toggle names it.

- [#177](https://github.com/Meito-ai/katana-sdlc-skills/pull/177) - `setup-katana-skills` now asks for a default slicing strategy, your feature-toggle solution and whether to plan toggles per feature or per epic, and saves them under `### Slicing`. Run `/setup-katana-skills slicing` to add or change only these lines. Without them, Katana uses `vertical, balanced` and says so.

## 0.23.3

### Patch Changes

- [#175](https://github.com/Meito-ai/katana-sdlc-skills/pull/175) - `build-up-spec` now asks, after publishing an epic, whether to slice it now, build it whole or decide later.
  
  - Building it whole records `Slicing: none` on the card and adds `ready-for-agent` once nothing is waiting. If your automation picks up everything labelled `ready-for-agent`, it now also picks up these epics.
  - `check-ready` and `intake` report such an epic ready whatever its size. An epic without the line is routed as before.
  - `implement-issue` delivers it without child tickets, as one PR per changed repo with commits named by requirement.

- [#175](https://github.com/Meito-ai/katana-sdlc-skills/pull/175) - `check-ready` and `intake` no longer send a ticket to slicing because of its size, and `implement-issue` builds it as it stands. If one requirement is blocked, `implement-issue` finishes the others, reports the gap and has `open-pr` open drafts that name it.

- [#175](https://github.com/Meito-ai/katana-sdlc-skills/pull/175) - `implement-issue` now continues an interrupted build when you run it again. It finds the item's branch, rechecks the requirements its commits name and builds the rest. If a finished requirement changed in the spec since, it names the requirement and asks whether to continue or restart. An unattended run stops and reports it instead.

## 0.23.2

### Patch Changes

- [#173](https://github.com/Meito-ai/katana-sdlc-skills/pull/173) - `check-merge` is a new skill that moves an issue to a state such as QA once every required PR has merged into its intended branch. Add `merged=<state>` to `States:` to turn it on, or `merged=none` to leave the move to people. Without a `merged` entry nothing changes. If a merge happens after `open-pr` stops watching, run `/check-merge <id>`. Existing installs need `check-merge` added, which `/setup-katana-skills` does.

- [#173](https://github.com/Meito-ai/katana-sdlc-skills/pull/173) - `slice-spec` now resumes an interrupted publication by matching your approved plan against every open and closed child issue. It creates only what is missing, keeps human edits, and pauses when a match is ambiguous or a page cannot be read.

- [#173](https://github.com/Meito-ai/katana-sdlc-skills/pull/173) - `issue-tracker` now protects shared backlogs, with shipped and custom adapters alike:
  
  - Issues an agent only discovers (through search, WSJF, comments or duplicate checks) stay read-only until you approve the change. `build-up-spec`, `bug-intake` and `intake` now ask before commenting on or closing a duplicate, and WSJF anchor scores need your approval. Unattended, `bug-intake` and `intake` note the possible duplicate on the reported issue, mark it `needs-info` and leave the original alone.
  - Every write ends as verified, pending, unknown or failed. An agent checks the live state before retrying, so a lost response no longer creates duplicates.
  - When the connection drops, the agent stops and returns the full unpublished text. An adapter marked `Connections: MCP only` never falls back to HTTP.
  - Adapters can carry a `## Capabilities` section. Existing custom adapters keep working; run `/setup-katana-skills tracker` and pick **Refresh adapter** to add it.
  - End-to-end verification offers close-only, safe deletion or manual cleanup, can resume after an interruption, and skips items other people changed or added to.

## 0.23.1

### Patch Changes

- [#170](https://github.com/Meito-ai/katana-sdlc-skills/pull/170) - `open-pr` now stays active for the full watch window (30 minutes by default, honouring user-specified durations and opt-outs) instead of ending early when CI passes:
  
  - Polls every 60–120 seconds for current head, CI checks, human and bot review submissions (including `COMMENTED` reviews and same-account feedback), inline threads, and conversation comments, then verifies and repairs confirmed in-scope defects on the same branch without another prompt.
  - Replies directly in each original inline thread with the fix commit SHA and verification (or code evidence when no change is needed, or the decision needed when disputed), resolves settled threads after the reply is visible on GitHub and GitLab, leaves disputed or human-decision threads open, and verifies the PR is still open on the expected commit while rereading live thread state so retries complete only unfinished work.
  - Runs a fresh check at the watch deadline and reports watch times, stop reason, current head and checks, addressed findings, linked open or blocked threads, and the resume command when stopping early.

- [#172](https://github.com/Meito-ai/katana-sdlc-skills/pull/172) - `wsjf` is now optional across Katana's planning skills (`build-up-spec`, `bug-intake`, and `slice-spec`): teams can uncheck it on first setup or install and remove it independently via `setup-katana-skills`, which clears setup-managed `WSJF scope:` on removal while flows publish cleanly without it. When `wsjf` is installed, `/wsjf` also accepts comparable examples supplied for the current run (including completed work) to inform estimates while keeping them out of live rankings and tracker write-back.

## 0.23.0

### Minor Changes

- [#167](https://github.com/Meito-ai/katana-sdlc-skills/pull/167) - `intake` reports when work is ready for `implement-issue` and starts implementation only when you ask. Ask to proceed in the same request or after seeing the readiness report.

### Patch Changes

- [#166](https://github.com/Meito-ai/katana-sdlc-skills/pull/166) - `setup-katana-skills` now lets teams configure a preferred language (such as Russian) for Katana conversations, interviews, approval gates, and new business-facing specifications via `### Language` in the managed `AGENTS.md` block, and supports `/setup-katana-skills language` to keep, change, or remove the preference independently. Unconfigured repositories continue to default to English with no migration required.

## 0.22.0

### Minor Changes

- [#160](https://github.com/Meito-ai/katana-sdlc-skills/pull/160) - Breaking release simplifying Katana from 36 to 22 purpose-organized skills:
  
  - **Reorganized SDLC skill paths by purpose:** moved surviving SDLC skills from `src/skills/sdlc/{flows,atomic,adapters,utilities}/` to `src/skills/sdlc/{planning,design,delivery,workspace,tracker}/`, removing the `atomic`/`flow` split, mandatory `Inputs`/`Outputs`/`Results` schemas, last-line result tokens, run folders, ledgers, attempt counters, and persisted timers.
  - **Rewrote delivery and design skills and added `security-review`:**
    - `implement-issue` now handles a direct request, single ticket, or whole spec (interactively or as a bounded headless worker in orchestrators such as Warp), reusing upstream `tdd`, `diagnosing-bugs`, and `code-review` from `mattpocock/skills` (`>= v1.3.2`) and recording one ADR per new significant approved decision.
    - `security-review` adds targeted, diff-grounded security review for changes affecting authn/authz, secrets, cryptography, untrusted input, queries, shell execution, endpoints, trust boundaries, CI/infra privileges, or security-sensitive dependencies.
    - `tech-design` folds in `triage-tech-design` and `draft-design`, skipping interruptions for routine patterns and requiring human approval before coding on significant open choices.
    - `open-pr` folds in PR monitoring and in-scope CI/feedback repair from `repair-pr` and `assess-pr`, preserves human edits via `visual-pr`, supports GitHub and GitLab plus description-only mode without host CLIs, and uses a minimal stateless guard before modifying an existing PR.
  - **Consolidated planning skills:** folded `triage-request` into `intake`, `reproduce-bug` into `bug-intake`, and `draft-slices` into `slice-spec`, while preserving discovery, specification, prioritization, and slicing workflows across `intake`, `bug-intake`, `build-up-spec`, `draft-spec`, `outcome-framing`, `wsjf`, `slice-spec`, `survey-area`, and `check-ready`.
  - **Retired 15 skills:** removed `build-issue`, `check-change`, `review-change`, `address-findings`, `verify-change`, `verify-behavior`, `create-verification-map`, `maintain-verification-map`, `repair-pr`, `assess-pr`, `triage-tech-design`, `draft-design`, `triage-request`, `draft-slices`, and `reproduce-bug`.
  - **Upgrade action:** update `setup-katana-skills` and run `/setup-katana-skills` to migrate pinned paths, remove retired pins and obsolete Katana hooks, and add `engineering/code-review` to your `mattpocock/skills` union pin. Consumer-authored verification maps, ADRs, tests, and runbooks are preserved untouched.

### Patch Changes

- [#162](https://github.com/Meito-ai/katana-sdlc-skills/pull/162) - `tech-design`, `implement-issue`, and `open-pr` now prioritize the simplest complete solution across code, tests, and evals: preferring safe reuse of existing code, platform features, or installed dependencies, going direct when reuse is unsafe or harder to maintain, and fixing shared causes once across affected callers while preserving safeguards and scope. Existing approval, ADR, review, and merge workflows stay unchanged, and no setup changes are required.

- [#161](https://github.com/Meito-ai/katana-sdlc-skills/pull/161) - - `implement-issue` now checks readiness on each tracked issue before moving or coding, reporting missing information, incomplete specs, pending UX design, oversized items, or open blockers while continuing independent ready tickets in a whole spec and preserving direct free-text work. Re-running `/setup-katana-skills` optionally installs `check-ready` alongside `implement-issue`; standalone `implement-issue` installs continue working with its built-in readiness rules.
  - `build-up-spec`, `draft-spec`, `slice-spec`, `bug-intake`, and `tech-design` now defer all tracker writes until approval, apply `ready-for-agent` only to eligible issues (never epics or UX-pending work), leave clearing `needs-ui-design` to designers, keep active work in progress after design approval, and prioritize waiting labels (`needs-info`, `needs-spec`, `needs-ui-design`) ahead of `needs-tech-design` during moves.
  - `issue-tracker` and `open-pr` now enforce incremental label updates (`addLabels`/`removeLabels` in Linear), preserve unrelated labels, types, parents, blockers, and readiness labels across moves, respect labels-only (`States: none`) workflows, move items to mapped `in-review` only when every expected PR is open and non-draft, and generate PR links through the tracker adapter's **PR link** operation (`Refs` for shared work and `Closes` for the PR completing an item in Linear).

## 0.21.4

### Patch Changes

- [#156](https://github.com/Meito-ai/katana-sdlc-skills/pull/156) - `repair-pr` now reports every active blocker, its remedy and the retry command together when it declines to repair a PR, and ensures interrupted takeovers are inspected before verification:
  
  - A declined PR's handoff keeps failed verification details and fixes, lost host-access needs and restoration steps, and the repair-cycle cap note alongside the original decline until a new commit moves the head.
  - Starting a fresh run or resuming after a writer lease expires on an already taken-over commit that still owes verification prompts the flow to inspect the commit before verifying it.
  - Refused checkout alignments now record their refusal status and affected paths in the decline reason instead of failing with unsupported flags.

## 0.21.3

### Patch Changes

- [#153](https://github.com/Meito-ai/katana-sdlc-skills/pull/153) - `implement-issue` now checks that each fix still serves the approved requirements before it spends another fix cycle, and pauses for the engineer when it cannot say how the next fix will make progress:
  
  - Before the first build it records what the checks must demonstrate: the obligations, representative passing and failing cases, and the limits of those checks (for example, the supplied examples rather than every paraphrase).
  - Before each fix cycle it records a decision. It continues without asking when a specific fix fits the approved scope. It pauses with one concrete question, the evidence, the attempts so far, the remaining budget and a recommendation when scope is unclear, an obligation would change, or no credible fix exists.
  - Work that would add a new capability, a broader guarantee or a departure from the approved design pauses before it starts; only the engineer can approve it.
  - A pause holds until the engineer answers, even across sessions: the run starts no further fix cycle and publishes no PR meanwhile. An answer reopens the question but never closes findings; a terminal scope conflict or an exhausted budget still stops the run.
  - Reassessment before cycles 2 and 3 comes before that decision, so a pause carries it too, and records the open-blocker trend. When blockers grow or a cause recurs, it also records what supporting code grew and whether a simpler design would meet the same obligations.
  - A continue decision must name every open blocking finding and cite the verification report and current review ledger it rests on, at the current commits. A decision made before the verification boundary changed, or resting on a report that changed or went missing, no longer starts a cycle. Cycles 2 and 3 cannot start without their reassessment.
  - A blocking finding that names no obligation, evidence or consequence goes back to review once with `Status: clarify`, still open and without spending a cycle; if review keeps it open, the next decision fixes it or pauses.
  - `address-findings` records `Result: expansion` when the only viable fix needs work beyond approved scope that nothing forbids; `implement-issue` then pauses for the engineer instead of stopping. Only a proven conflict with an approved rule or decision stays a terminal `scope-conflict`. `address.mjs apply --only <IDs>` answers just the findings sent back to review.
  - A mistyped decision status blocks the cycle until a corrected decision is appended; it no longer opens a pause that only an engineer answer could clear.
  - After a clarify, the next decision rests on the clarifying re-review's ledger, including any blocker it raises; a worker's `expansion` clears only with an engineer answer to a pause that names its finding; `address.mjs apply --only` refuses IDs that are not open.
  - A pause raised during the first build needs no finding IDs or obligations, and a build choice that breaks a criterion pauses like an expanding one. After a pause is answered, the earlier reassessment no longer serves: a fresh one is appended, never edited in, and the latest one counts.
  - A pause is asked only once `rounds.mjs status` lists it as pending, so a pause stated only in the reply can no longer be lost between sessions. A branch with run records but no commits yet resumes, so a fresh session finds a pause the first build raised. Once the engineer answers that pause, the build reruns with the answer. A build-pause record too malformed to read now holds round 0 instead of counting as no pause.

- [#149](https://github.com/Meito-ai/katana-sdlc-skills/pull/149) - `draft-spec` now writes self-contained issue descriptions so engineers can understand what goes wrong today, who is affected, and when and how the workflow changes without opening the parent spec or prior conversation:
  
  - Opens `## What to build` with the plain-language problem and intended outcome before technical details, keeping the existing issue headings and machine-readable fields unchanged.
  - Names each affected stage, who acts there, and what changes compared with today for multi-stage work, and distinguishes existing interfaces from proposed additions or changes when `## Key interfaces` is settled.
  - Explains trigger, rationale, recipient choices, and non-blocking status for warnings, and shows a concrete step-by-step sequence with observed and expected results when event order, retries, or restarts matter, while keeping simple standalone issues concise with no invented stages, warnings, or requirements.
  - Marks every `## Key interfaces` and `## Testing seams` line of an agent-drafted design `(agent-chosen; prior art: …)`; a seam's own `prior art:` field no longer stands in for the marker.

- [#151](https://github.com/Meito-ai/katana-sdlc-skills/pull/151) - `build-issue`, `address-findings`, `review-change` and `implement-issue` now test related operations together, so a fix that breaks another path fails before re-review:
  
  - `build-issue` records a state rule whenever one operation reads state another writes and correctness depends on order, repetition, interruption or recovery. It names the rule's source, operations, shared state, failure and recovery, sequences and test, and writes sequence tests that check the rule after every step and name the rule, start state and steps when they fail. A change with no such operation says `none` and why, and keeps its ordinary tests. A new `state-rules.mjs check` validates the summary against the commit: sources, test files and names as written (in any language), results and drift since the summary. Every rule's test sits in the owning repo's normal suite; an end-to-end verification scenario never stands in for it.
  - `address-findings` groups findings by the rule they break, extends the rule's sequence test, shows it failing at the reviewed code and passing after the fix, and reruns the related sequences, so a regression on a third path spends an attempt in the same cycle. It takes `state-rules` and writes the updated summary to `state-rules-output`.
  - `review-change` takes `state-rules`: its reviewers derive each rule from the approved sources and report omitted operations or sequences and tests that reject allowed behaviour. A missing test is Important only with its named rule and a shown coverage gap.
  - `implement-issue` hands off, retries and resumes only when the state-rule check passes at the same commit, on one repo and per repo across repos, and passes the newest summary to the build, fix and review steps.

## 0.21.2

### Patch Changes

- [#148](https://github.com/Meito-ai/katana-sdlc-skills/pull/148) - - `triage-tech-design` and `build-issue` now flag unresolved ordering, interruption, retry and concurrency interactions (`state interaction`) under default significance rules while keeping settled transitions routine, and still report affected operations and interaction risk when repository `adr-conventions` classify a choice as routine.
  - `draft-slices` and `slice-spec` now split independent lifecycles while keeping interacting operations together, flag slices with 11 or more estimated acceptance criteria with advisory keep-together or split recommendations (no warning at 10 or fewer; count alone never forces a split), and recheck cap feasibility on initial and revised breakdowns without altering existing children.
  - `build-issue`, `address-findings`, `implement-issue` and `open-pr` now record, recover, commit-verify and render `## Significant decisions` (alternatives, trade-offs, evidence and complete justification/bounds/results/limitations/uncertainty for optional focused formal models alongside executable sequence tests), omitting the section when none exist and refreshing it in place without duplication.

- [#146](https://github.com/Meito-ai/katana-sdlc-skills/pull/146) - `implement-issue` and `address-findings` now track fix-cycle measurements and prevent repeated failed corrections:
  
  - `implement-issue` validates each round's measurements, stage dispatch and return times, finding origins and reviewed commit pins before completing a round, withholding completion on missing or inconsistent records while accepting valid round 0 runs, failures before review and justified unavailable observations.
  - `implement-issue` runs recurrence reassessment before cycle 2 and cycle 3 edits (including on resume), matching blockers across prior open and closed findings, replacement IDs, locations and repositories, reusing valid assessments at matching pins and stopping terminally on approved-scope conflicts.
  - `address-findings` allows up to three in-scope correction attempts per defect class per outer cycle (counting the first attempt and recovering consumed attempts across retries, replacement IDs and owning repositories), requires passing final targeted checks before marking a fix as fixed, and escalates exhaustion or scope conflicts while preserving unrelated work and prior commits.

## 0.21.1

### Patch Changes

- [#143](https://github.com/Meito-ai/katana-sdlc-skills/pull/143) - `implement-issue`, `repair-pr`, `setup-katana-skills` and `issue-tracker` now support optional, independent `in-progress` and `in-review` board transitions under `States:`:
  
  - `setup-katana-skills` offers `in-progress` and `in-review` independently during fresh setup and `/setup-katana-skills tracker` reconfiguration, so either move can be opted into or left to native automation.
  - `implement-issue` moves eligible items to `in-progress` immediately before the first build (including across repositories), leaves the board state unchanged if work stops before publication, and moves to `in-review` once every expected PR (including any home map PR) is published, open and non-draft.
  - `repair-pr` reconciles later observations as writer (such as a draft PR promoted to ready for review or a pending tracker write after an interrupted run) without consuming repair cycles.
  - `issue-tracker` Move an item preserves non-workflow labels (including `ready-for-agent`), uses conditional writes where supported, and verifies moves by reading the item back to report observed conflicts. Existing configurations remain unchanged until you opt in.

- [#145](https://github.com/Meito-ai/katana-sdlc-skills/pull/145) - `slice-spec`, `draft-slices` and `issue-tracker` now support pre-draft slice sizing, execution-order ticket publication, and an epic dependency diagram:
  
  - `slice-spec` recommends a ticket count and granularity (`fine`, `balanced` default, or `coarse`) after analysing the epic and asks once for an optional positive whole-number maximum (for new tickets only) and granularity before drafting, passing sizing preferences through `decisions` on every draft.
  - `draft-slices` respects session-only granularity and optional max-new caps while guarding requirement coverage, one-session verifiability, and unchanged existing children; infeasible caps return the smallest feasible breakdown with a clear explanation, and invalid caps block before writing.
  - `slice-spec` orders approved tickets by dependencies and descending WSJF (keeping unscored positions and ties in approved order), pauses before writing on cycles or unresolved blockers, prefixes new batch titles with `n/N ·`, places tickets in execution order within each column where supported (reporting the numbering fallback otherwise), reconciles existing children on partial reruns, and refreshes one `## Execution plan` Mermaid diagram in the epic body while preserving card, WSJF and `# Spec` sections.

## 0.21.0

### Minor Changes

- [#141](https://github.com/Meito-ai/katana-sdlc-skills/pull/141) - - `repair-pr` now recovers safely after outside pushes and interrupted writes. Each push records the commit it means to leave before it starts. A push whose outcome was lost or uncertain is checked against the host before any other write: if it landed, it is recorded without pushing again and only the description refresh is left; if it did not, the cycle may retry it.
  - Following the printed `/repair-pr <URL>` after someone else pushed takes up their head with their commits intact. The run's own unpushed repair is set aside, never replayed onto the new head, and kept under `refs/katana/preserved/<branch>/` when the checkout is moved. The new head, and every linked PR verified with the old one, is verified and reviewed independently before success or another push. The evidence of the former head no longer counts. If the contributor already fixed the defect, nothing is repaired; if the head moves again, the PR pauses again.
  - A fresh explicit run carries over what the previous run verified at the same head, and verifies any head no earlier run here verified. A monitoring record that cannot be trusted is never used: an automatic handoff stops with the command that starts a fresh run, and an explicit request starts one beside it, reporting the earlier run incomplete with what is missing. Neither resets a budget automatically.
  - New `scripts/recover.mjs` reads the commits and files since the expected head, and moves a checkout to the new head only by a fast-forward or by setting the run's own repair aside. Local changes, someone else's unpushed commits and rewritten history leave the checkout untouched.

## 0.20.0

### Minor Changes

- [#136](https://github.com/Meito-ai/katana-sdlc-skills/pull/136) - `check-ready` now applies the one-session test to issues as well as epics. An issue that spans several separate areas, seams or criteria groups ends `blocked: slice first (<what makes it too big>)`, and an epic's `slice first` names its reason the same way. An issue whose criteria sit at one seam stays `ready: issue`. `implement-issue` reports the reason and points to `/slice-spec <id>` for an issue as for an epic.

- [#139](https://github.com/Meito-ai/katana-sdlc-skills/pull/139) - - `repair-pr` now repairs a published PR instead of only reporting on it. A failing check or a current bot finding that the change caused, a conflict, or a required base update gets one of the run's three repair cycles. The cycle is reserved before any edit and covers every linked PR the attempt changes. A cause outside the change is reported with its evidence and uses no cycle; unrelated code and check configuration stay as they are.
  - A conflict or required update merges the PR's actual base into its own branch, never the other way round, and never by rebase or force push. The flow resolves a conflict only when the result follows mechanically from both sides, such as keeping two independent additions or regenerating a lockfile. Otherwise it abandons the merge, restores the branch and names the affected paths. A newer base alone changes nothing while the PR still merges.
  - A repair is pushed only after its checks pass and a fresh-context verification and review, stamped for the new commits, show no failure or missing evidence. Otherwise it stays local and the handoff names its commit and checkout. Each push goes through `open-pr` with the PR's URL, expected head and deadline, refreshes the GitHub visual for that commit and keeps the review status. A merge or closure seen during a repair stops further writes to that PR, and the handoff lists each cycle, write and outcome per URL.
  - `repair-pr` now requires `build-issue`, `check-change`, `verify-behavior`, `review-change` and `open-pr`, plus `resolve-workspace` in a factory repo. Rerun `/setup-katana-skills` to install them.

- [#137](https://github.com/Meito-ai/katana-sdlc-skills/pull/137) - `review-change` re-reviews outstanding claims and reports why new blockers appeared; `implement-issue` records round measurements for resumed and linked changes.

- [#140](https://github.com/Meito-ai/katana-sdlc-skills/pull/140) - - New `check-change` runs the implementer's checks: the required commands, configured mutation testing and the changed eval scenarios. It reuses current results, failures included, and writes a commit-stamped report.
  - New `verify-behavior` is the independent verifier's step. It observes criteria, affected map journeys and feature runs in the running product, and it copies the build's scripted results without rerunning them.
  - `verify-change` keeps its `combined`, `e2e-only` and `features-only` calls and runs each one through `check-change` or `verify-behavior`. Install both alongside it.
  - `implement-issue` hands a build off only once `rounds.mjs ready` finds the checks report clean and passing at the pinned commit. When two fresh workers are available, review runs beside runtime verification (`review-change` with `evidence-pending: yes`) and is then reconciled against the final report. `rounds.mjs route` and `open-pr` refuse the preliminary ledger.

### Patch Changes

- [#136](https://github.com/Meito-ai/katana-sdlc-skills/pull/136) - `implement-issue` runs the changed evals before the first review. With `E2E:` configured, the implementer's own `verify-change` call collects evidence, so the scenarios a change adds or edits and those of changed skills run at hand-off. A failing scenario reruns the build, a budget block is a `gap` naming the plan's estimate, and the verifier receives that report as `previous-evidence`. Regression-only scenarios wait for the epic-end run or your request.

- [#139](https://github.com/Meito-ai/katana-sdlc-skills/pull/139) - - `review-change` no longer ends `blocked: needs sub-agents` when the harness caps how many sub-agents run at once. It launches reviewers and validators in batches up to that limit and blocks only when it cannot start any. Its coverage report now names what each axis examined: criteria by number, each standards file and rule, the code paths, and the entry points and trust boundaries, each section with its own `Gaps:` line, and the reply repeats its `Validator dispatches:` line.
  - `verify-behavior` names what selected each affected map journey (the touched file, entry point or dependency), not just a category. A source that only concerns the same area, without naming a weakened map expectation, no longer leaves it undetermined: the base expectation is kept and checked.
  - `address-findings` runs a fix's checks on the uncommitted change and commits only when they pass.
  - `assess-pr` takes actionable findings only from failing checks, bot feedback and the merge state. It never reviews the code itself.
  - `build-issue` runs only its `checks` input as checks, never a `Checks:` line found in a shared standards file.
  - `open-pr` writes nothing when it blocks in step 1.
  - `maintain-verification-map` passes the absolute participant lines from its plan to every later step, so a recheck run from the candidate worktree still finds the code repos. A live pass that finds a failing case still runs `confirm` before its report, and a suspected regression counts only when that full live pass observed it.

- [#136](https://github.com/Meito-ai/katana-sdlc-skills/pull/136) - - `implement-issue` runs each fix cycle, in every repo of the work item, and each eval failure's diagnosis in a fresh subagent, so long review rounds no longer fill the session's context. Each fix is checked with the single-test command your `Checks:` line names, and the full Checks run once per cycle.
  - `address-findings` checks each fix with the specs that cover the files it touched, using the `checks` you pass.

- [#134](https://github.com/Meito-ai/katana-sdlc-skills/pull/134) - - `implement-issue` now shows each PR URL as soon as it exists and then hands the PR, or the whole linked set, to `repair-pr` in the same session. It requires `repair-pr`: rerun `/setup-katana-skills`, which now installs it with `implement-issue`. If publication stops partway, the handoff keeps every URL already opened and names the step that stopped. With no URL at all, no monitoring run starts: `implement-issue` itself reports the blocker, the remedy, the branch, the failed step and the `/implement-issue <input>` command that resumes it.
  - `repair-pr` now watches a PR set for one bounded run of 30 minutes and three repair cycles; observing never uses a cycle. The run starts at first publication when `implement-issue` hands off, or when you run `/repair-pr <URL>`. It reports success only from an assessment taken after every remaining PR has stayed clean for two minutes: the pass that counts is the first one after that window. A merge or closure retires that PR at once. A push by someone else pauses that PR and the PRs verified with it, and the run hands off at once when nothing else is left to watch.
  - `repair-pr` keeps each run in the branch's run folder. A second invocation during a run joins it without becoming a second writer, including one started from another repository's checkout of a linked set. A later invocation after the session stopped resumes the run with its deadline and used cycles. Running `/repair-pr <URL>` after a run has ended starts a fresh run and keeps the old one. Every unfinished PR in the handoff names its blocker, the remedy and the exact command to continue, merged and closed PRs get a final status, and no PR's review status changes.

- [#138](https://github.com/Meito-ai/katana-sdlc-skills/pull/138) - - `review-change` reports examined areas and gaps for each axis, then records each independently confirmed instance of a defect.
  - `address-findings` tests and commits related fixes together per owning repo, with a separate outcome for each finding.
  - `implement-issue` records a design reassessment before the third fix cycle when a blocker recurs.

- [#136](https://github.com/Meito-ai/katana-sdlc-skills/pull/136) - `verify-change` escapes literal pipes in every report table cell, not only in check commands, so quoted output such as `Orders: 2 | Paid: 1` in an evidence row no longer splits the row and drops its evidence file.

## 0.19.0

### Minor Changes

- [#132](https://github.com/Meito-ai/katana-sdlc-skills/pull/132) - - `implement-issue` now opens a verified PR ready for review when the review accepts it and no required evidence is missing. One decision covers the whole publication: a single PR, a trivial change, every linked PR of a work item across repos and the home repo's map PR. An evidence gap keeps the whole set in draft with each gap named. A failed check or a blocking finding still withholds every PR.
  - `open-pr` refreshes a known PR when you pass its URL as `pr`, the head its branch should hold as `expected-head`, and optionally a `deadline`. Before each write (the push, the description and the visual block) its new `scripts/guard.mjs` confirms the PR belongs to `origin`, is still open on this branch, and that it and `origin`'s branch are at the expected head in time. If any of these fails, the run ends `blocked: refresh withheld on <url>: <reason>`. A refresh keeps the PR's review status: it never turns a ready PR back into a draft, never opens a replacement PR and never recreates a deleted branch.
  - `open-pr` now settles the code host, its CLI and any open PR before it pushes. On GitHub it requires `visual-pr` and ends `blocked: missing visual-pr` before any push when it is missing. A failed visual refresh now ends `blocked: visual-pr on <url>: <reason>`. GitLab merge requests and `describe-only` work as before.
  - `setup-katana-skills` brings `visual-pr` with `implement-issue` or `open-pr` on GitHub: when `origin`, or in a factory repo a linked repo, is there. Rerun setup after upgrading so it installs `visual-pr` before your next GitHub PR.

### Patch Changes

- [#133](https://github.com/Meito-ai/katana-sdlc-skills/pull/133) - Interviews ask fewer, clearer questions and approvals bind to what you saw:
  
  - `build-up-spec`, `bug-intake`, `tech-design`, `implement-issue`, `setup-katana-skills`, `setup-factory-repo` and `clone-code-repos` share one interview guide: every question is `❓ **Q<n> — …**` with lettered options or yes/no and a bolded recommendation, numbers never get reused, and `Q3 B, Q4 Yes` or `Yes to all` answer only the questions addressed.
  - Each design draft shown is a numbered revision (`r1`, `r2`, …). A material edit lists what changed and needs its own `Approve design revision r<n>?`; publication asks `Approve publication?` separately, and `Yes to all` approves neither.
  - `draft-spec` walks every wait, timeout, retry limit, failure and handoff back to who continues and where, or marks it terminal, before design.
  - `survey-area` reads a workflow or product the request cites as a model at its primary source and records what it does, what needs configuration and what stays unverified.
  - `draft-design` names every caller (the starting flow, people who need the capability on their own, any external orchestrator) before comparing designs, and asks about a formal model only when tests and evals cannot cover the invariant.
  - `issue-tracker` keeps search output bounded (id, title and state; every page; deduplicated) and checks each saved write against the approved fields and relations.

- [#130](https://github.com/Meito-ai/katana-sdlc-skills/pull/130) - - New `repair-pr` flow: run `/repair-pr <URL>`, `/repair-pr <number>` in the repo, or `/repair-pr` on a branch with one open PR to diagnose an existing GitHub PR or GitLab merge request and its linked PRs at their current revision. It works on PRs Katana did not open, reconstructing the scope from the linked item, the description, Git and any local reports. It changes nothing, and hands back each PR's outcome, risks, evidence links and the exact command to continue. An ambiguous selection lists each candidate's command; an unreadable host names the access to restore. Needs `gh` or `glab` signed in.
  - New atomic `assess-pr`: judges one `katana-pr-snapshot/1` snapshot at an expected revision as `stopped`, `incomplete`, `repair`, `pending` or `clean`, with reasons, actionable findings and deferred feedback. Checks of older revisions are disregarded, bot feedback is sorted into actionable, duplicate, stale, cosmetic, disputed and out-of-scope, and human comments and log text never start work.
  - `setup-katana-skills` offers both. Picking `repair-pr` also installs `assess-pr`, `build-issue`, `verify-change`, `review-change`, `open-pr`, `issue-tracker` and, on GitHub, `visual-pr`.

## 0.18.0

### Minor Changes

- [#128](https://github.com/Meito-ai/katana-sdlc-skills/pull/128) - `implement-issue` now runs from design approval to an open PR without asking you about implementation choices; only a change of repository scope still comes back to you. You decide at the spec and design gates; the PR is where you validate the result.
  
  - `address-findings` no longer escalates a decision-needed finding. It decides the choice by the nearest settled criterion, ADR, standard or prior art, fixes or answers the finding, and records `F<n>: <question> -> <choice>, per <rule> (implementer)` in its reason. The ledger script accepts that as settled. Only a fix it cannot make is escalated. If you call `address-findings` from your own orchestrator, expect decided findings where you used to get escalations.
  - A `build-issue` `decision needed` is decided the same way, and `build-issue` records the answer as a `Decided: <question> -> <answer> (implementer)` commit trailer. An implementer answer never replaces one a person gave: a build that cannot follow an approved decision stops instead.
  - `open-pr` lists every implementer decision with the settled decisions and the rule it followed. They are facts of the change, not questions.
  - `review-change` marks a finding `Decision needed: no` when its fix follows by direct analogy from a criterion, accepted ADR or standard, and names that rule.
  - `draft-spec` lists every entry path of a failure-case (EARS *Unwanted*) criterion, such as setup, reconfigure, refresh, retry or resume. It covers each path or puts it under Out of scope, so a gap becomes a question at the spec gate.
  - `(implementer)` is a new answerer in `decisions`. The go-ahead rules in `check-ready`, `bug-intake` and `draft-spec` still reject it, as they reject any agent.

- [#125](https://github.com/Meito-ai/katana-sdlc-skills/pull/125) - `issue-tracker` gains a `Board:` line and checks each item's own workflow before moving it:
  
  - **GitHub board moves now need `Board: <owner>/<number>`**, which names the Project the moves use, apart from where items are filed. Run `/setup-katana-skills tracker` to set it; without it, GitHub moves are skipped and reported. An issue from outside the `Backlog:` repo moves only when it is already on that Project.
  - Every adapter's **Move an item** checks the item's own workflow (its team, project or board). An item filed outside the default project still moves when its workflow has the state. Otherwise the move is skipped and reported, and the tracker lines stay unchanged.
  - `States: none` records a deliberate labels-only choice: flows set labels and move nothing.

### Patch Changes

- [#127](https://github.com/Meito-ai/katana-sdlc-skills/pull/127) - `setup-katana-skills` now connects a custom tracker by discovery instead of a written description:
  
  - Choose **Other** and connect the tracker's MCP server, point setup at its HTTP API documentation and base URL, or both. Setup reads the tools and documentation first and asks only about what they leave open.
  - A compatibility report maps all 12 tracker operations to native support, a fallback, missing, or documented but untested. When a required operation is missing, setup explains the gap and offers to save an inactive draft, and your current settings stay.
  - Setup previews the generated Markdown adapter and its path (for example `docs/agents/trackers/orbit.md`) before writing it. Credentials are referenced by source name only.
  - **Refresh adapter** rediscovers the tracker and shows a diff that keeps your manual edits and lists conflicts. A refresh that finds a required operation missing is refused, and the current adapter stays.
  
  `issue-tracker` documents the custom adapter format, including connections, credential sources and each operation's connection, in its new `custom.md`.

- [#129](https://github.com/Meito-ai/katana-sdlc-skills/pull/129) - - `draft-spec` adds a placeholder only for an unsettled entry path into a situation a criterion already covers. A failure case no input raises, such as an empty result or an unrecognised value, becomes a recommendation in `Report:` instead of a placeholder criterion, so a fully decided issue no longer drafts as unready. An issue's `## WSJF` heading stays empty for the caller to score, never `[add WSJF]`.
  - `check-ready` keeps its spec review reasons inside the `Spec review:` parentheses and ends with the result line.
  - `maintain-verification-map` runs `verify-change` in full for the live pass and the recheck: its plan, every case, then `confirm`. A case that fails on the pack's steps is driven again with the current source's steps, and passing only then makes it drift rather than a suspected regression. The report keeps the template's lines, including the filtered `Scope:` line and `path:line` source references.

- [#125](https://github.com/Meito-ai/katana-sdlc-skills/pull/125) - `setup-katana-skills` can now change tracker settings without reinstalling anything:
  
  - Run `/setup-katana-skills tracker`, or ask during setup to change tracker settings. Focused mode skips skill selection and installation. It lets you keep, change or remove the tracker, change the team, project or board, edit state mappings or WSJF scope, move the settings between the committed block and a local file, refresh a custom adapter, or verify access. Every change is previewed first and nothing is written until you confirm.
  - Full setup now shows the current tracker settings and recommends keeping them. It flags state mappings the workflow no longer has, and still asks for settings a newly picked skill needs. Declining lets you change the settings in the same run, then setup carries on.
  - The state mapping step shows current and proposed destinations for all six states, and records a deliberate labels-only choice as `States: none`.

- [#129](https://github.com/Meito-ai/katana-sdlc-skills/pull/129) - `setup-katana-skills` now offers three ways to verify a tracker connection, built-in or custom, once you pick the backlog, board and state mappings, and later through **Verify access** in `/setup-katana-skills tracker`:
  
  - **Skip** makes no calls and saves the configuration unverified when its documented support covers the required operations. Flows still check access before they use the tracker.
  - **Read-only** checks access, lists targets and reads issues, labels and workflow states, writing nothing.
  - **End-to-end** lists the writes and their possible notifications, webhooks and automation, then asks you to choose a destination (a sandbox when there is one) and approve. It works only on test issues titled `[katana verification]` and a test label of its own. Afterwards it deletes or closes the issues, deletes the label where the tracker allows it, and links anything left behind.
  
  The report marks each of the 12 operations verified, documented but untested, failed or unsupported. On failure you can retry, fix the connection and continue, save unverified when eligible, or cancel. A failed check never replaces your current configuration. `issue-tracker` documents the procedure in its new `verify.md`.

## 0.17.0

### Minor Changes

- [#121](https://github.com/Meito-ai/katana-sdlc-skills/pull/121) - `create-verification-map` and `maintain-verification-map` now keep one product map in the factory repo, instead of a pack in each child repo:
  
  - `create-verification-map`, run from a factory repo, drafts one map across the child repos the product runs from, in the factory repo's own `docs/verification`. It pins each child at the full revision of its fetched default branch and proves the map at those revisions. On your approval it commits the map and its `Verification:` line on the factory repo's current branch. Children get no commit, branch or katana block. It now needs `resolve-workspace` in a factory repo: rerun `/setup-katana-skills` to install it.
  - `maintain-verification-map` drops the `repo`, `ref` and `branch` inputs. Run it on a clean checkout of the factory repo's branch: it pins each child the map lists (or takes `participants`), reads their code at those revisions, sweeps their churn and lands a repair in the factory repo. A caller that passed `repo` for a child now audits the factory repo's map instead.
  - A product map's `README.md` lists its code repos under `## Repositories` and qualifies source paths and shared dependencies as `<repo>:<path>`; the index checker reports a qualifier naming no listed repo and an unqualified path.
  
  Existing packs in child repos are left where they are and still work when the skills run inside that child.

### Patch Changes

- [#122](https://github.com/Meito-ai/katana-sdlc-skills/pull/122) - `implement-issue` now builds one work item across several code repos when you run it in a factory repo. Each target repo gets its own branch and worktree (a plain clone gets a linked one beside it, so your clone keeps its branch), and its own build and checks there, with the commands `resolve-workspace` found for it. The factory repo keeps its branch and never runs its own `Checks:` for a target. The run stops with a build handoff: each changed repo's base and head, each unchanged dependency's revision, and every check result by repo. In a single repo nothing changes.
  
  - `implement-issue` stops before any branch when a target repo is unavailable or a repo's role differs from the issue's `## Repository scope`. Its `scripts/targets.mjs` binds the targets, and `--repo` prepares one target alone, so a runner can schedule each target separately.
  - `build-issue` takes optional `checkout`, `repo` and `standards`, so it can build in another repo's worktree under both the shared standards and that repo's own.
  - `verify-change` takes optional `checkout`, `repo`, `checks` and `mutation`, so it can check a repo that has no katana block. Its report now stamps `Worktree:`, and `Repo:` when given. Its `scripts/handoff.mjs` joins the per-repo reports into the build handoff and rejects one that proves no clean passing build, naming the repo.
  
  Linked code repos need no Katana install. No action is needed.

- [#123](https://github.com/Meito-ai/katana-sdlc-skills/pull/123) - `implement-issue` now updates the factory repo's product map and verifies the combined product when one work item spans several code repos:
  
  - After every target repo's checks pass, it updates the map once, against all their diffs together, in a map-only commit on the item's branch in the factory repo. When no mapped feature changed, the factory repo gets no commit and no branch.
  - A fresh sub-agent then verifies the combined product at exactly the handed-off revisions, as an independent worker would. A journey that fails across repos blocks publication even when every repo passed its own checks, and an unavailable dependency becomes a named evidence gap.
  - `build-issue` takes an optional `code-diffs` input for this map-only run. Its new `scripts/code-diffs.mjs` qualifies each changed file as `<repo>:<path>` and lists the map features those files touch.
  - `verify-change` takes an optional `handoff` for an integrated `e2e-only` run from a factory checkout at the map's candidate. It compares the map at its own base and candidate, selects journeys from both versions by every repo's diff, and pins each repo at its handed-off revision. Its report lists each tested revision. On a recheck it reruns the journeys whose code, dependency or map revisions changed.
  - `verify-change`'s `scripts/handoff.mjs` adds the map's base and candidate to the build handoff. Its new `resolve` command checks a handoff against another worker's own checkouts and commands, then prints the `participants` lines for that worker.
  
  Single-repo runs are unchanged. No action is needed.

- [#124](https://github.com/Meito-ai/katana-sdlc-skills/pull/124) - `implement-issue` now takes a work item that spans several code repos all the way to linked draft PRs, run from the factory repo:
  
  - A fresh reviewer checks each changed repo against the shared standards and that repo's own conventions, then reviews all the diffs together, including every shared contract at the tested revisions. Each finding names the repo it belongs to and the revision it was reviewed at.
  - Fixes go to the repo that owns each failure. All repos share one budget of three fix cycles, kept across sessions. A failure left in any repo withholds every PR of the item.
  - It opens one draft PR per changed repo, plus a factory repo PR only when the product map changed. Each PR lists its sibling PRs, the tested revisions and the combined outcome, including any evidence gaps. With several PRs, each references the item without closing it. A single PR still closes it as before.
  
  The atomic skills gain optional inputs for this, and single-repo calls are unchanged:
  
  - `review-change` takes `handoff`, `participants` and `workspace`. Across repos only, its ledger adds `Repo:` and `Revision:` to each finding, and it checks that the integrated report tested every repo at its handed-off head.
  - `address-findings` takes `repo` and `checkout` to fix one owning repo's findings, from a checkout at or after the reviewed revision.
  - `open-pr` takes `checkout` and `related`. `visual-pr` takes `checkout`, and its CLI takes `--checkout`.
  - `issue-tracker`'s **PR link** gives non-closing link text for each tracker.
  
  No action is needed.

- [#119](https://github.com/Meito-ai/katana-sdlc-skills/pull/119) - `intake`, `bug-intake`, `build-up-spec`, `tech-design`, `slice-spec` and `implement-issue` now keep a work item's repository scope from intake to pickup when you run them in a factory repo, one whose `AGENTS.md` carries the `<!-- factory-repo:start -->` block. There they run `resolve-workspace` and pass its bindings on as `workspace`. In a single repo nothing changes: the flows need no `resolve-workspace`, ask nothing new and add no section to your items.
  
  To use it in a factory repo, rerun `/setup-katana-skills` there: it installs `resolve-workspace` with the flows. Until you do, the flows stop and name it.
  
  - `survey-area`, `reproduce-bug` and `draft-design` take an optional `workspace`: the bindings `resolve-workspace` returns, or ones you write in its format. `survey-area` reads each target and dependency repo at its checkout and returns a `## Repository scope` table with each repo's role, evidence and ADRs. `reproduce-bug` runs in the repo where the reported path starts, and only there, and names it on line 2 (`Repository: <name>`). `draft-design` qualifies interfaces and coupling by repo.
  - `draft-spec` keeps `## Repository scope` in the epic PRD and each issue. `draft-slices` names each slice's repos on a `**Repos**` line.
  - A repo the item might newly change is a decision, not a fact. An interactive flow asks you. `intake` and `bug-intake` record their recommendation as provisional, and `build-up-spec`, `slice-spec` and the bug inquiry put it to you before anything is published.
  - At pickup, before it chooses a branch, `implement-issue` stops when a target repo is unavailable, checks the issue's scope against its epic PRD with `scripts/scope.mjs`, adds a newly found dependency to the issue, and takes a new or dropped target to the design gate.

- [#124](https://github.com/Meito-ai/katana-sdlc-skills/pull/124) - `reproduce-bug` now states that nothing may precede the `Reproduction:` line of its reply, so a caller always reads the outcome from line 1.

- [#119](https://github.com/Meito-ai/katana-sdlc-skills/pull/119) - `resolve-workspace` is a new atomic skill. Run from a factory repo, or from a single repo, it maps the repos a work item spans and returns workspace bindings inline, or also to an `output` path:
  
  - each repo's role (`home`, `target`, `dependency` or `unrelated`) with its evidence, taken from the item, a recorded `## Repository scope`, the code, the registry or the verification map;
  - where each repo is checked out on this machine: the worktree on its default branch, in a bare-clone container or a plain clone alike, else that branch's committed files;
  - the factory repo's shared knowledge base, standards, ADRs and map, and each repo's own instructions, standards, ADRs and commands, each command with its source;
  - an unavailable repo's effect: `blocks implementation` for a target, `evidence gap` for a dependency, `none` for an unrelated repo.
  
  A linked repo needs no Katana install. When the evidence leaves a repo's role open, it ends `decision needed` with one question. An orchestrator can skip it and pass bindings it writes itself; the format is in the skill's `bindings.md`.

- [#119](https://github.com/Meito-ai/katana-sdlc-skills/pull/119) - `setup-factory-repo` now recognises the factory repo by its `<!-- factory-repo:start -->` block, whatever its folder is called; a name such as `acme-factory` only flags a candidate to adopt. A rerun pre-selects the repos recorded in both the block and its area files, and matches a bare-clone container by its remote. Nothing to do: rerun it as before.

- [#119](https://github.com/Meito-ai/katana-sdlc-skills/pull/119) - `setup-katana-skills`, run in a factory repo, now lists the linked repos with their layout and checkout, points you to `/clone-code-repos` for missing ones, leaves the checks to each linked repo, and installs `resolve-workspace` with the planning and implementation flows. Rerun `/setup-katana-skills` in your factory repo to pick it up. In a single repo it offers nothing new.

- [#121](https://github.com/Meito-ai/katana-sdlc-skills/pull/121) - `verify-change` takes an optional `participants` input in `features-only` mode: one `<name>@<revision>: <path>` line per code repo a product map spans. It runs each from a worktree of its own at exactly that revision, names the map revision and every participating code revision in the report, records a case that needs an unavailable repo as a gap naming that repo, and removes the worktrees at teardown. Single-repo packs need nothing new.

## 0.16.5

### Patch Changes

- [#117](https://github.com/Meito-ai/katana-sdlc-skills/pull/117) - `maintain-verification-map` is a new atomic skill. It audits a verification pack against the source and the running product, on demand or from CI, cron or a factory stage. It reviews every in-scope feature against the source, drives every case through `verify-change` in `features-only` mode, and looks through recent changes for journeys that no case covers. It then ends in one of three outcomes:
  
  - `Outcome: clean`: coverage is complete and nothing needs repair. It makes no commit.
  - `Outcome: changed`: documentation or harness drift is repaired. The repair is proved live on a candidate commit, then lands on the current branch as one commit that touches only the pack.
  - `blocked: <reason>`: a suspected regression, an unproved or out-of-pack repair, incomplete coverage or a dirty checkout. It returns the report with its evidence and makes no commit.
  
  Run from a factory repo, pass the child repo as `repo`: the audit runs on the child's remote default branch in a worktree of its own, never touches the child's checkouts, and lands a repair on a new child branch for you to push. Without `repo` it ends `blocked: missing repo`, since a factory repo holds no pack, and lists each recorded child with the `repo` path to pass and whether it has a pack.
  
  It never edits product code or product tests, and it never pushes. Install it with `verify-change`, which `setup-katana-skills` now picks with it. The external scheduling pattern is under "Scheduled verification map maintenance" in `docs/orchestration.md`.

## 0.16.4

### Patch Changes

- [#116](https://github.com/Meito-ai/katana-sdlc-skills/pull/116) - New flow `create-verification-map`: run `/create-verification-map` to give an application repository its first verification pack.
  
  - From a factory repo, it lists the child repos, covers the one you pick, and records the pack on a new branch of that child, built from its remote default branch, without touching the child's checkouts. Push the branch and open a PR in the child. Inside a single repo or a monorepo, it records the pack on the current branch.
  - It reads the code and asks only for facts the code cannot tell, drafts the pack on a candidate worktree, and proves it live through `verify-change` in `features-only` mode: one journey per surface, then every indexed feature, with at most three corrections.
  - It records the pack and its `Verification:` line, in one local commit, only after you approve the diff, evidence and gaps. A rejected or unproved draft records nothing and leaves its reports, evidence and draft patch in the run folder.
  
  Install it with `/setup-katana-skills`; it needs `verify-change`.

- [#114](https://github.com/Meito-ai/katana-sdlc-skills/pull/114) - - `triage-request`: header lines (`Route:`, `Goal:`, `Next:`, `Kind:`, `Duplicate of:`) now carry only the exact value token, keeping rationale under `## Evidence`.
  - `triage-tech-design`: `significant-decisions` entries always prefix a significance rubric line rather than an artifact-lifecycle row name, and `routine-choices` entries name the concrete prior-art symbol, route, or file.
  - `draft-design`: `## Coupling` writes bare `none` when no cross-module integration applies, `## Alternatives` explicitly compares all four axes, and `## Open choices` keeps options pipe-separated.
  - `build-issue`: `decision needed` blocks repeat one declared option verbatim in `Recommendation: <option> - <why>`.
  - `reproduce-bug`: both the report file and inline reply begin with `Reproduction: <outcome>` on line 1 even when `output` is passed.
  - `verify-change`: `## Evidence` rows record literal artifact paths and exact `<feature-id>/<case-id>` identifiers.

- [#116](https://github.com/Meito-ai/katana-sdlc-skills/pull/116) - `setup-factory-repo` now leaves each child repo's verification pack and its `Verification:` line in that repo, and never installs, builds or launches a child repo's product while it inventories. Its report points at `/create-verification-map`, run from the factory repo, for a child that has something to run and no pack.

- [#116](https://github.com/Meito-ai/katana-sdlc-skills/pull/116) - `setup-katana-skills` now keeps an existing `Verification:` line, including a custom path or `none`, when it rewrites the Katana block. Before, a rerun dropped it. It offers `create-verification-map` as an optional pick and names `/create-verification-map` in its report without running it.

## 0.16.3

### Patch Changes

- [#112](https://github.com/Meito-ai/katana-sdlc-skills/pull/112) - - `build-issue` takes an optional `verification-map` and keeps the verification pack current in the PR. It updates the feature files the change touches, and adds a feature file and index row for each new user-facing feature even without a knowledge base. These go in their own commit before the final checks, and the report's Docs line lists them.
  - `review-change` takes an optional `verification-map` and treats the pack as a standard. A changed user-facing surface whose coverage is missing, stale or weakened without an approving criterion, design decision or ADR raises an Important Standards finding.
  - `implement-issue` now passes its `Verification:` line to `build-issue` and `review-change` as well as `verify-change`.

- [#112](https://github.com/Meito-ai/katana-sdlc-skills/pull/112) - - `survey-area` takes an optional `verification-map`. Its area notes gain a `## Verification map` section that cites the relevant feature IDs, entry points and testing seams.
  - `reproduce-bug` takes an optional `verification-map`. It reproduces through the matching mapped journey and, after teardown, reports the result or the exact blocker.
  - `intake`, `build-up-spec`, `bug-intake`, `slice-spec` and `tech-design` read the `Verification:` line and pass it to `survey-area` and `reproduce-bug`. When the line is unset or `none`, they run as before.

## 0.16.2

### Patch Changes

- [#111](https://github.com/Meito-ai/katana-sdlc-skills/pull/111) - - `verify-change` now reads the verification map at the merge base as well as at HEAD and compares the two by feature and case ID, so a change cannot weaken its own checks. Removed features or cases, a disabled pointer and altered assertions are listed in `## Evidence`. Without an approving source, the base expectation is checked and a violation is a `fail`. An authorization that cannot be settled is a `gap` with both versions. An unreadable base map is a `gap`, and a pack new at HEAD says no baseline exists.
  - `verify-change` selects regression journeys from both map versions, including consumers of a shared dependency that the change removed from a feature file. When impact is uncertain (dependency manifests, pack helpers or a surface runbook changed), it widens to the affected surface or the full map and records why.
  - `verify-change` takes a new optional `approvals` input: the approved issue, PRD and ADRs that may authorize a changed expectation alongside `criteria`. `implement-issue` passes it to the verifier. Other orchestrators should pass the same documents, or an intended expectation change made without an approving criterion reports `fail`.

- [#110](https://github.com/Meito-ai/katana-sdlc-skills/pull/110) - - `verify-change` now uses a configured verification pack in `combined` and `e2e-only` evidence runs to exercise each user-visible criterion through its matching feature case (falling back to direct or scripted driving when unmatched) and to regression-check existing journeys whose entry points, source paths, or shared dependencies the diff touches. Criteria and `Feature: <feature-id>/<case-id>` regression rows stay in `## Evidence` so `open-pr` draft risk warnings surface every gap unchanged; repositories with no pack configured keep existing behavior, and an unreadable configured pack records a `gap` while falling back for criteria.
  - `verify-change` rechecks with `previous-evidence` now rerun prior failures, gaps, and any case whose expectation, recipe, dependencies, relevant code, environment, or artifact changed or cannot be confirmed, while invariant-derived criteria cite property tests or scripted results instead of bounded model results alone.
  - `implement-issue` now resolves `Verification:` and passes `verification-map` to `verify-change`, preserves any existing `Verification:` line when recording repo facts, and routes mapped `fail` rows through the existing three fix cycles before stopping prior to publication.

- [#108](https://github.com/Meito-ai/katana-sdlc-skills/pull/108) - `verify-change` now supports ticketless verification-pack runs (`mode=features-only`), ships the verification pack contract (`pack-contract.md`), and includes a deterministic pack index checker (`scripts/check-pack-index.mjs`).
  
  - Pass `mode=features-only`, `features=<ids|all>`, `output`, and `evidence` (with an optional `verification-map` path overriding the `Verification:` line under `### Implementation` in `AGENTS.md` / `CLAUDE.md`) to exercise selected pack features without ticket `criteria` or scripted checks.
  - Run `scripts/check-pack-index.mjs <pack-dir>` to catch malformed index rows, duplicate feature IDs, dead links, missing feature files, and unindexed feature files before driving.
  - Existing `combined` and `e2e-only` callers keep their current bindings and behavior unchanged.

## 0.16.1

### Patch Changes

- [#106](https://github.com/Meito-ai/katana-sdlc-skills/pull/106) - `draft-design`, `triage-tech-design` and `build-up-spec` now check every durable artifact's lifecycle, frame design questions in one consistent grilling round, and publish one item per spec session.
  
  - `draft-design` adds `lifecycle.md` and emits `## Artifact lifecycle` (one nine-row table per added or changed durable artifact: `creates`, `reads`, `modifies`, `validates`, `detects drift`, `when missing`, `existing consumers and parsers`, `automated callers`, and `precedence when two artifacts disagree`, or `none`). Any row code and inputs cannot answer is written `open: <the question>` and listed under `## Open choices` with options and a recommendation.
  - `triage-tech-design` ships the same `lifecycle.md` and reports each unanswerable durable-artifact lifecycle row among the choices judged under its significance rubric.
  - `build-up-spec` runs `draft-design` before asking any engineering question when design is settled now, turns `draft-design`'s open choices and `open:` lifecycle rows into one numbered grilling design round, blocks approval and publication while any lifecycle row is open, re-checks duplicates across all pages before the preview, publishes one item per session (offering a separate item only as its own explicit grilling question), and asks once after publishing a ready epic whether to slice it now or stop with `/slice-spec <id>`.
  - `draft-spec`, `tech-design` and `implement-issue` preserve `## Artifact lifecycle` alongside `## Coupling` and require resolving `open:` lifecycle rows before design approval.

## 0.16.0

### Minor Changes

- [#103](https://github.com/Meito-ai/katana-sdlc-skills/pull/103) - `draft-design`, `draft-spec`, `tech-design`, `implement-issue` and `build-up-spec` now assess cross-module coupling and draft parallel design alternatives for significant decisions with multiple defensible options. Update any runner that parses `draft-design` drafts to save `## Coupling` and keep `## Alternatives` for the gate only.
  
  - `draft-design` adds `coupling.md` (Balanced Coupling: abstraction level, integration strength, distance, domain volatility, balance rule and lifecycle coupling) and emits `## Coupling` in every draft (`- <A> → <B>: shares <knowledge>; <strength>, <distance>, <volatility>; balanced | <action>`, or `none`). Strong, distant and volatile integrations are revised or listed under `## Open choices` before emitting.
  - When `gaps` holds an unsettled significant decision with two or more defensible options, `draft-design` runs at most one DESIGN-IT-TWICE fan-out (three fresh sub-agents in parallel, plus a fourth for weakest integration strength when the coupling lens applies; sequential in context when sub-agents are unavailable), compares them in `## Alternatives` on depth, locality, seam placement and coupling, and recommends one. When no such decision is open, it drafts a single design with no fan-out.
  - `draft-spec`, `tech-design`, `implement-issue` and `build-up-spec` save `## Coupling` alongside `## Key interfaces` (issue) or `## Implementation decisions` (epic PRD), present `## Alternatives` at the Engineer's gate without saving it, and record rejected alternatives as alternatives considered in `## Proposed ADRs`.

### Patch Changes

- [#104](https://github.com/Meito-ai/katana-sdlc-skills/pull/104) - `implement-issue` hands a checked commit to a fresh verifier for code review, shared contract checks and end-to-end scenarios. It preserves the three-cycle fix limit across resumes, stops before publishing when a blocker remains, and flags unavailable required evidence in draft PRs.
  
  `verify-change` still supports combined verification and now offers an E2E-only mode and reuse of scripted results stamped with the same commit.

## 0.15.0

### Minor Changes

- [#100](https://github.com/Meito-ai/katana-sdlc-skills/pull/100) - `reproduce-bug`, `bug-intake`, `check-ready`, `draft-spec` and `build-issue` now let a named person green-light a bug fix without a confirmed reproduction:
  
  - `reproduce-bug` now reports `Reproduction: not run` when a required service, account, credential or data set is unreachable, naming the system and error seen; its triage notes replace `**What we still need from you:**` with `**Next steps:**` naming retry and go-ahead. If your orchestrator switches on `reproduce-bug`'s first line, handle `Reproduction: not run` alongside `confirmed`, `insufficient detail` and `failed`.
  - `bug-intake` offers **retry later** or **go ahead** after `not run`, adds a go-ahead option to the numbered inquiry after `insufficient detail` or `failed`, and posts `not run` triage notes with `needs-info` when unattended (reply `"go ahead"` or rerun `/bug-intake <id>` once the system is back).
  - A named person's go-ahead (`Proceed without a confirmed reproduction? -> yes (<who answered>)`, live or on resume — never `(provisional)` or an agent) publishes `ready-for-agent` with `## Current behaviour` headed `Unconfirmed (go-ahead: <who>, <date>):`, keeping `needs-info` if expected behaviour is still a placeholder.
  - `check-ready` treats `Unconfirmed (go-ahead: <who>, <date>):` from a named person as buildable (`ready: issue`) while plain `Unconfirmed:` still returns `blocked: unconfirmed current behaviour`.
  - `build-issue` commits a failing regression test at the issue's seam as the reproduction before changing production code, and ends `decision needed` naming the behaviour it could not reproduce if that test passes before any fix.

- [#102](https://github.com/Meito-ai/katana-sdlc-skills/pull/102) - `triage-tech-design`, `draft-spec`, `build-issue` and `open-pr` now separate architecturally significant design decisions, the ones worth an ADR and an Engineer, from routine choices. Update any runner that calls them.
  
  - `triage-tech-design` returns `verdict: significant` or `verdict: routine` and lists `significant-decisions` and `routine-choices` in place of `open-decisions`. `settled` and `needed` are gone. Route `significant` to `draft-design` and an Engineer, and continue on `routine`.
  - Each significant decision names the rubric line it meets. Pass the repo's ADR conventions as `adr-conventions` to judge by them instead of the default rubric. The `needs-tech-design` label adds `requested`.
  - `draft-spec` takes only an approved draft as `design-context`. Its `design` directory marks each interface and seam it drafts `(agent-chosen; prior art: …)`.
  - `build-issue` decides a routine seam the issue doesn't list and keeps building. It records the choice as a `Decided:` commit trailer and lists it under **Decided in the build**. An unlisted significant choice still ends `decision needed`.
  - `open-pr` takes `Design: routine in <issue>` as its design `triage-line`. Its `design` input can carry the choices decided in the build.

### Patch Changes

- [#102](https://github.com/Meito-ai/katana-sdlc-skills/pull/102) - `build-up-spec`, `tech-design` and `implement-issue` no longer stop for an Engineer when a change's design is routine.
  
  - `build-up-spec` drafts routine interfaces and test seams without the timing question, and shows them at the spec gate with the prior art each follows.
  - `tech-design` names why a routine item needs no Engineer and asks **draft anyway / stop**.
  - When `needs-tech-design` is the only reason a change is significant, `tech-design` and `implement-issue` ask **draft anyway / clear the label**.
  - `implement-issue` lists the choices decided during the build in the PR.

## 0.14.0

### Minor Changes

- [#98](https://github.com/Meito-ai/katana-sdlc-skills/pull/98) - `triage-tech-design` now checks whether technical design is needed. Update and rerun `setup-katana-skills` to add it to the spec, implementation and standalone design flows.
  
  - If your runner reads a verdict from `draft-design`, call `triage-tech-design` first with the item and any label mapping. Read `verdict`, `rationale` and `open-decisions` from the YAML report.
  - For `settled`, skip drafting. For `needed`, call `draft-design` with the item and the report as `gaps` when ready. It now returns a draft on success.
  - Pass the settled report or completed draft to `draft-spec` as `design-context` to avoid a second draft.

### Patch Changes

- [#98](https://github.com/Meito-ai/katana-sdlc-skills/pull/98) - `tech-design` lets an Engineer approve and save an issue or epic design without rescoring, slicing or writing code. Update `setup-katana-skills` and rerun it to install the flow on its own or with `build-up-spec` or `slice-spec`.
  
  - `build-up-spec` uses the same design check as implementation. It asks about timing only when design work remains and timing is open.
  - `implement-issue` rechecks saved designs and carries applicable approved ADR proposals into the build, including designs approved in a previous session.

## 0.13.0

### Minor Changes

- [#96](https://github.com/Meito-ai/katana-sdlc-skills/pull/96) - `setup-katana-skills` now migrates every moved, merged, and retired SDLC skill path in one run, and the SDLC skills ship with updated inline-first contracts and shorter prompts. Run `/setup-katana-skills` after upgrading to rewrite your `apm.yml` pins automatically:
  
  | Old `<path>` | New `<path>` | Change |
  |---|---|---|
  | `sdlc/flows/issue-tracker` | `sdlc/adapters/issue-tracker` | Moved from `flows/` to `adapters/` |
  | `sdlc/flows/bare-clone-workflow` | `sdlc/utilities/bare-clone-workflow` | Moved from `flows/` to `utilities/` |
  | `sdlc/flows/branch-shutdown` | `sdlc/utilities/branch-shutdown` | Moved from `flows/` to `utilities/` |
  | `sdlc/atomic/triage-design` | `sdlc/atomic/draft-design` | Merged into `draft-design` (`Design: settled` inline return) |
  | `sdlc/atomic/formal-model` | `sdlc/atomic/draft-design` | Folded into `draft-design` (optional `model` directory port) |
  | `sdlc/atomic/record-adrs` | `sdlc/atomic/build-issue` | Folded into `build-issue` (optional `adr-conventions` / `approved-adrs`) |
  | `sdlc/atomic/update-docs` | `sdlc/atomic/build-issue` | Folded into `build-issue` (optional `knowledge-base`) |
  | `sdlc/atomic/draft-prd` | `sdlc/atomic/draft-spec` | Merged into `draft-spec` (`level: epic`) |
  | `sdlc/atomic/draft-issue` | `sdlc/atomic/draft-spec` | Merged into `draft-spec` (`level: issue`) |
  | `sdlc/atomic/restate-input` | _(removed; folded into `build-up-spec` and `bug-intake`)_ | Folded directly into calling flows |
  
  For custom orchestrator callers:
  
  - `survey-area`, `check-ready`, `triage-request`, `reproduce-bug`, `draft-design`, and `build-issue` return structured text inline by default (`done`) and write a file only when passed an optional `output` (or `triage-notes`) path; short text inputs across atomic skills accept inline text or a file path.
  - `draft-spec` replaces `draft-prd` and `draft-issue` (`level: issue | epic`, `parent-prd` and `current` inputs, inline label plan and grounding report); `verify-change` makes `criteria` optional unless `evidence` is passed; `reproduce-bug` drops `reporter`; `issue-tracker` and `setup-katana-skills` drop `Triage owner:`.

- [#94](https://github.com/Meito-ai/katana-sdlc-skills/pull/94) - `draft-design`, `build-issue`, `check-ready`, `verify-change`, `review-change`, `address-findings`, `open-pr`, and `implement-issue` now consolidate the implementation-stage skills and switch short inputs and outputs to inline-first I/O:
  
  - `draft-design` now triages whether design is already settled (returning `Design: settled` with its rationale inline by default, or to an optional `output` path) and handles optional formal modelling directly, replacing `triage-design` and `formal-model`.
  - `build-issue` now handles optional pre-code ADR commits (`adr-conventions`) and post-build knowledge-base doc updates (`knowledge-base`) as distinct commits and returns its build report inline by default (with an optional `output` path), replacing `record-adrs` and `update-docs`.
  - `check-ready` now accepts inline text or file paths for its inputs and returns its readiness report inline by default (with an optional `output` path).
  - `verify-change` makes `criteria` optional unless `evidence` is passed and accepts inline text or a file path; `review-change`, `address-findings`, and `open-pr` accept inline text or file paths for short spec/design inputs while keeping file/directory ports for ledgers, verification reports, e2e evidence, and PR bodies.
  - `implement-issue` drops the temporary pickup folder and intermediate issue/PRD/criteria files, keeping branch-scoped disk state only for formal models, verification reports, e2e evidence, multi-round review ledgers, reviewed commit SHAs, and PR bodies.
  - After upgrading, run `/setup-katana-skills` to migrate removed `triage-design`, `formal-model`, `record-adrs`, and `update-docs` pins in `apm.yml` automatically.

- [#95](https://github.com/Meito-ai/katana-sdlc-skills/pull/95) - `draft-prd`, `draft-issue` and `restate-input` are gone, and `intake`, `build-up-spec`, `bug-intake` and `slice-spec` no longer shuffle files through a run folder:
  
  - `draft-prd` and `draft-issue` are merged into one skill, `draft-spec`, which takes `level: issue` or `level: epic`. Its parent-PRD input is now `parent-prd`, an epic's current card is `current` (as an issue's already was), and the label plan and grounding report come back in the reply instead of the `labels` and `report` files.
  - `restate-input` is gone: `build-up-spec` and `bug-intake` restate their input themselves, and still hand a request of the other kind to each other.
  - `triage-request`, `reproduce-bug` and `survey-area` return their result in the reply, and write it to a file only when you pass `output` (or `triage-notes`). Their text inputs, and those of `draft-slices` and `outcome-framing`, take inline text or a file path.
  - `intake` writes no file at all, and `build-up-spec`, `bug-intake` and `slice-spec` keep results in the conversation, using a scratch directory only for the files `draft-spec`, `outcome-framing`, `draft-slices` and `wsjf` write. A flow hands the next one its decisions and area notes in the conversation, not a folder.
  
  If you call these skills from your own orchestrator, rename the inputs above and read the results from the reply, or pass `output`. Run `/setup-katana-skills` after upgrading: it replaces `draft-prd` and `draft-issue` pins with one `draft-spec` pin and removes the `restate-input` pin.

- [#93](https://github.com/Meito-ai/katana-sdlc-skills/pull/93) - `issue-tracker`, `bare-clone-workflow`, and `branch-shutdown` move out of `src/skills/sdlc/flows/`: `issue-tracker` now lives at `src/skills/sdlc/adapters/issue-tracker`, and `bare-clone-workflow` and `branch-shutdown` live under `src/skills/sdlc/utilities/`. Run `/setup-katana-skills` after upgrading to rewrite existing `apm.yml` pins automatically through its moved-paths migration table.

- [#91](https://github.com/Meito-ai/katana-sdlc-skills/pull/91) - `reproduce-bug`, `setup-katana-skills` and `issue-tracker` drop unused fields:
  
  - `reproduce-bug` removes the unused `reporter` input and its `<reporter's handle>` placeholder in triage notes. Drop `reporter` from any orchestrator binding that passed it.
  - `setup-katana-skills` and `issue-tracker` remove the unused `Triage owner:` prompt and configuration line. Any existing `Triage owner:` line in your `## Katana skills` block is ignored and can be removed on your next `/setup-katana-skills` run.

### Patch Changes

- [#91](https://github.com/Meito-ai/katana-sdlc-skills/pull/91) - `implement-issue`'s design gate now invokes `Move an item` to `ready` after replacing `needs-tech-design` with `ready-for-agent` when your `States:` line maps `ready`, matching `build-up-spec`, `bug-intake` and `slice-spec`.

- [#91](https://github.com/Meito-ai/katana-sdlc-skills/pull/91) - `intake` now writes an epic's PRD and an item's blockers when fetching a tracker item, and passes `prd`, `blockers` and `label-map` into `check-ready` so custom label names and open blockers are respected during triage.

- [#91](https://github.com/Meito-ai/katana-sdlc-skills/pull/91) - `bug-intake` and `build-up-spec` no longer abort before step 1 when their peer flow is not installed: each now checks for the peer flow only if a wrong-kind run-folder hand-off actually triggers.

## 0.12.1

### Patch Changes

- [#88](https://github.com/Meito-ai/katana-sdlc-skills/pull/88) - `bare-clone-workflow` no longer aborts silently in `bare-clone-init.sh` when cloning a remote without a default `HEAD`: it now prints its error message instructing you to pass the initial branch argument, and succeeds when you pass one.

## 0.12.0

### Minor Changes

- [#87](https://github.com/Meito-ai/katana-sdlc-skills/pull/87) - `bug-intake`, `build-up-spec` and `slice-spec` now move each item they label to the board column the `States:` line maps its state to, so the board shows what each item waits for:
  
  - The label is always set; the move happens only for a state the `States:` line maps. A state it leaves out stays a label only, and nothing reports it.
  - An item with several katana labels moves to the first mapped state in the order `wontfix`, `needs-info`, `needs-tech-design`, `needs-ui-design`, `needs-spec`, `ready`.
  - A mapped state the move cannot reach (the tracker lacks it, or no transition leads there) leaves the item where it is, and the report names the item and its state.
  - An item closed as `wontfix` is still closed, then moves to the `wontfix` column when one is mapped, and never to another column.
  - An epic moves only to a design state from `build-up-spec`, and to `ready` once `slice-spec` has published its tickets.
  - `setup-katana-skills` asks, for each katana state, whether it gets a column or stays a label, and asks for a `ready` column whenever a waiting state gets one. A `States:` line you already recorded now moves items to every state it maps: re-run `setup-katana-skills` to keep a column only for the states you want one for.

### Patch Changes

- [#85](https://github.com/Meito-ai/katana-sdlc-skills/pull/85) - `build-up-spec`, `slice-spec`, `check-ready`, `triage-request` and `bug-intake` now label a feature that needs a UI design `needs-ui-design`, which stops the build but not the slicing, and only a person closes work as `wontfix`:
  
  - `build-up-spec` grills a new "UI design" branch (`settled (<link>)`, `needed` or `none`) and labels the item `needs-ui-design` on `needed`. A user who decides the work will not be done ends the interview: the reason is posted as a comment, and the item is labelled `wontfix` and closed.
  - `draft-slices` marks each slice `UI: yes | no`, and `slice-spec` labels a `UI: yes` ticket `needs-ui-design` while its epic is labelled so.
  - `check-ready` reports `blocked: needs ui design` for an issue so labelled, and `triage-request` ends with the same line instead of routing it. An epic so labelled can still be sliced.
  - `bug-intake` ends as `wontfix`, with a reason comment, when an answer to its inquiry confirms the behaviour is intended.
  - `intake` and `triage-request` never close an item as `wontfix`.
  - `draft-issue` and `draft-prd` plan `needs-ui-design` from the decisions file and offer it to create.
  - `setup-katana-skills` writes the designer rule into the `## Katana skills` block: attach the design under `## Sources`, then remove `needs-ui-design`. Re-run it to get the rule.

## 0.11.0

### Minor Changes

- [#83](https://github.com/Meito-ai/katana-sdlc-skills/pull/83) - `bug-intake` now puts every missing fact into one numbered inquiry, and no longer previews or grills:
  
  - When a person runs it, the inquiry is asked in the conversation, as many rounds as it takes, until they answer or tell it to proceed. Told to proceed, it publishes with the gaps left as placeholders and `needs-info`.
  - When nobody runs it, the inquiry is posted as a triage-notes comment with `needs-info`, and your tracker handles notifications.
  - The spec gate and preview are gone, and `bug-intake` no longer needs `grilling` from `mattpocock/skills`. A bug that fails to reproduce always asks.
  - A confirmed bug published `ready-for-agent` ends with `/implement-issue <id>`.
  - Run again on an issue nobody has replied to, it ends `blocked: no reply yet` and posts nothing.
  - With no `Backlog:` line and nobody at the keyboard, it ends `blocked: no Backlog line`.

## 0.10.0

### Minor Changes

- [#80](https://github.com/Meito-ai/katana-sdlc-skills/pull/80) - `issue-tracker` and `setup-katana-skills` gain the tracker groundwork that routing requests through katana builds on:
  
  - The label `needs-design` is now `needs-tech-design`, with no alias. `draft-issue`, `draft-prd`, `check-ready`, `triage-design`, `build-up-spec`, `slice-spec` and `implement-issue` read and offer the new name; rename the label in your tracker, or map it in your label map.
  - `issue-tracker` has a twelfth operation, **Move an item**: it sets the tracker state that a `States:` line maps a katana state to, and leaves the state unchanged, saying so, when nothing maps. Every adapter (Linear, GitHub, GitLab, Jira) documents its native move. No flow calls it yet.
  - `setup-katana-skills` asks for and records two new tracker lines beside `Tracker:`: `States: <katana state>=<tracker state>, …` and `Triage owner: <handle>`. Its label report names `needs-tech-design`.
  - On Linear, an epic's PRD is now a `# Spec` section in the epic's body, as on the other trackers, instead of an attached document. Epics already published keep their attached document until you move it into the body.

### Patch Changes

- [#82](https://github.com/Meito-ai/katana-sdlc-skills/pull/82) - `intake` hands over cleanly, and `slice-spec` asks once.
  
  - `bug-intake`, `build-up-spec` and `slice-spec` take `intake`'s run folder and its area notes, and run no `survey-area` of their own. Run standalone, they survey as before. `slice-spec` also takes the epic's id from `intake`.
  - `bug-intake` and `build-up-spec` pass `restate-input` the kind from `triage-request`'s `Kind:` line. When `restate-input` reports the other kind and nobody settled the kind (no answer, or a `(provisional)` one), the flow records the corrected kind and hands the request to the other flow, once. When a person settled it, the run ends `blocked: kind disagrees`.
  - `slice-spec` stops once, at the breakdown. After you approve it, it drafts, scores and publishes without a ticket preview or a WSJF edit round. A ticket whose draft keeps a placeholder or an open design choice is published `needs-info`, and the final report lists those tickets, the grounding corrections and the WSJF ranking. A missing label is created without asking.
  - `build-up-spec` no longer asks "slice it now?": a published epic not labelled `needs-tech-design` goes straight to `slice-spec`.

## 0.9.1

### Patch Changes

- [#78](https://github.com/Meito-ai/katana-sdlc-skills/pull/78) - New `intake` flow: `/intake` takes any request (free text, an error report or a tracker item) and runs the flow that fits it, so nobody has to pick one.
  
  - It searches the tracker for the same work, then runs `survey-area`, `check-ready` and `triage-request`, and hands off without asking: `bug-intake`, `build-up-spec`, `slice-spec` or `implement-issue`. `bug-intake` and `build-up-spec` take its run folder, so they reuse what the same inputs would give.
  - A question it can answer from the repo it answers itself, read-only and with citations, ending `Change needed: yes` or `no`. On `yes` it triages again as a change.
  - A duplicate gets a comment on the original, and a tracker request is closed as its duplicate. That is its only tracker write.
  - A question a skill returns is answered with its recommendation, marked `(provisional)`, and the next flow's gate shows it to a person.
  - Picking `intake` in `/setup-katana-skills` also picks `survey-area`, `check-ready`, `triage-request` and the four flows it hands off to; rerun setup to add the `/intake` line to your agents block.

## 0.9.0

### Minor Changes

- [#76](https://github.com/Meito-ai/katana-sdlc-skills/pull/76) - `build-up-spec` now treats a duplicate the way `bug-intake` does, and both flows take a run folder from a caller.
  
  - When the tracker search finds an item that tracks the same work, `build-up-spec` comments on it, closes a tracker input as its duplicate and stops, asking nothing. A candidate parent epic is still a grilling question with a recommendation, and so is an item that only overlaps.
  - Both flows reuse an output already in a run folder they are given only when the skill would run with the same inputs. `bug-intake` always runs `survey-area` again, because `expected` is a new input to it.
  - A feature request given to `bug-intake`, or a bug given to `build-up-spec`, still stops and points to the other flow.

## 0.8.0

### Minor Changes

- [#74](https://github.com/Meito-ai/katana-sdlc-skills/pull/74) - `bug-intake` now stops for a person only when the bug is unclear, and it now writes to the tracker without asking.
  
  - A clear bug is published with `ready-for-agent` and no question. The restatement strike, the draft confirm and the preview are gone, and so is the duplicate menu. After it drafts and scores, the flow runs `check-ready` on the draft. On `Spec review: not required` it publishes.
  - On `Spec review: required`, `blocked: placeholder in criteria` or `blocked: unconfirmed current behaviour`, it opens a **spec gate** (`spec-gate.md`): `grilling` with one question per reason, a redraft, then a preview. The gate's first round shows the restatement's lines with their sources. With no `Backlog:` line it asks for the target, and it offers to create a missing label.
  - A question a skill returns, such as a severity, is answered with its recommendation, written to the decisions file as `(provisional)`. A provisional answer makes `check-ready` require the spec gate.
  - `insufficient detail` publishes with `needs-info` and the triage notes. A `failed` reproduction opens the gate, which offers asking the reporter or stopping.
  - A Critical bug is reported first, with "fix now".
  - A duplicate gets a comment on the original. A tracker report is also closed as its duplicate, and the run stops with both links. To refine the original, run `bug-intake` on its id.
  
  What to do: install `check-ready` (`setup-katana-skills` picks it with `bug-intake`). `bug-intake` now declares `grilling` from `mattpocock/skills` in its own `apm.yml`, so a repo that pins `mattpocock/skills` at an older ref than v1.3.2 must raise it.

## 0.7.0

### Minor Changes

- [#71](https://github.com/Meito-ai/katana-sdlc-skills/pull/71) - `check-ready` now says whether a bug's spec needs a person's review before it is published.
  
  - On a bug it judges ready, the report carries a `Spec review:` line after the `Bug:` line: `Spec review: required (<reasons>)` or `Spec review: not required`. An item that is not a bug gets no such line, and the report's first line is unchanged.
  - Review is required when `decisions` holds a question whose last answer is `(provisional)`, or when the expected behaviour is backed by neither the report, the docs nor the tests.
  - New optional inputs: `decisions`, `area-notes` (from `survey-area`) and `reproduction` (from `reproduce-bug`). Pass them to get a judgment from more than the item alone.
  - A `decisions` file with a line that is not `<question> -> <answer> (<who answered>)` ends `blocked: decisions is malformed`.
  
  If you parse the report, read the reason from the line after `Spec review:` (or after `Bug:` when the item is not a bug) rather than from the third line.

### Patch Changes

- [#73](https://github.com/Meito-ai/katana-sdlc-skills/pull/73) - `triage-request` is a new skill that decides what an incoming request is and where it goes next. It takes free text, an automated error or bug report, or a backlog item, and writes one route: `answer`, `bug`, `feature`, `slice`, `ready` or `duplicate`, with `Goal:`, `Next:` and `Kind:` lines that an orchestrator can route on.
  
  - It is an atomic skill in the factory set: run it after `survey-area` and `check-ready`, passing `input` and `origin` (`text`, `report` or `tracker`), and optionally `candidates`, `readiness`, `area-notes` and `decisions`.
  - A goal or kind it cannot settle ends `decision needed` with a fixed question; add the answer to `decisions` and run it again. It ends `blocked` on a malformed `origin` or `decisions` file, a closed item, an epic with no open child, or an open blocker.
  - `setup-katana-skills` offers it. Nothing else changes: no existing skill calls it yet.

## 0.6.0

### Minor Changes

- [#67](https://github.com/Meito-ai/katana-sdlc-skills/pull/67) - - `review-change`: the ledger it writes opens with an `Outcome:` line under its marker, computed by the script: `decision needed` when an open finding needs a decision, otherwise `revision needed` when an open `Important` finding remains, otherwise `accepted`. Route on that line instead of deriving it from each finding.
  - `review-change` and `address-findings` now end `blocked: malformed ledger` when the `Outcome:` line disagrees with the findings. A ledger written before this release has no such line and is still accepted; `address-findings` adds it to the ledger it writes.
  - `open-pr`: new optional input `describe-only` (`yes` or `no`, default `no`). With `yes` it writes the description to `output`, pushes nothing, opens no PR and ends `done: <output>`, on a machine without `gh` or `glab`.
  - `visual-pr`: new optional port `output`. With it the block goes into that file, stamped with local `HEAD`, and no PR is read or changed; the CLI is `write --output <path>`. Without it, nothing changes.
  
  If you read a ledger yourself, `Outcome:` now sits between the marker and the first `## F` block.

### Patch Changes

- [#69](https://github.com/Meito-ai/katana-sdlc-skills/pull/69) - `check-ready`, `triage-design` and the skills that read `decisions` now give the same result on a copy a tracker stored as on the original, and stop on a `decisions` file they cannot read.
  
  - `check-ready`, `triage-design`: a placeholder counts with or without backslash escapes, so `\[add bound\]` (how a tracker may store `[add bound]`) ends `check-ready` as `blocked: placeholder in criteria`.
  - `draft-prd`, `draft-issue`, `draft-slices`, `draft-design`, `reproduce-bug`, `build-issue`, `outcome-framing`: `decisions` is read as published Markdown. One wrapping code fence is removed and a backslash before a punctuation mark is ignored.
  - The same skills end `blocked: decisions is malformed` when a non-blank line of `decisions` is not `<question> -> <answer> (<who answered>)`. Before, they read such a line as best they could. A file written as `<question> -> <answer> (<who answered>)` lines, one per line, is unaffected.

## 0.5.0

### Minor Changes

- [#65](https://github.com/Meito-ai/katana-sdlc-skills/pull/65) - `outcome-framing`, `draft-design`, `draft-prd` and `draft-issue` now return a `decision needed` as three lines, with the result line last, and take every answer through `decisions`. An orchestrator reads the result from the last line of the reply and hands each answer back the same way.
  
  - The reply ends with `Options: <A> | <B>`, then `Recommendation: <option> - <why>`, then `decision needed: <question>`. Before, `draft-issue` and `outcome-framing` opened the block with `decision needed:` and ended it with `Recommendation:`, and `draft-prd` passed `draft-design`'s on as it was.
  - `outcome-framing`: the `answers` input is removed. Pass `decisions`, a file of `<question> -> <answer> (<who answered>)` lines, where the last line for a question holds.
  - `draft-design`, `draft-prd` and `draft-issue`: the `formal-model` input is removed. Answer the formal-model question with a `decisions` line such as `Generate a formal model of this design? -> no (the epic's design is agreed)`. `draft-prd` and `draft-issue` hand their `decisions` on to `draft-design`.
  - `build-up-spec`, `implement-issue`, `slice-spec` and `bug-intake` pass answers this way, so they keep working unchanged for you.
  
  If you call these skills from your own orchestrator, stop passing `answers` and `formal-model`: append the answer to your `decisions` file and run the skill again.

- [#65](https://github.com/Meito-ai/katana-sdlc-skills/pull/65) - `build-issue` now reads an answer from its `decisions` input instead of waiting for an edit to the issue, and ends a `decision needed` with `Options:`, `Recommendation:`, then `decision needed: <question>`, the result line last. If you call it from your own orchestrator, append the answer to your `decisions` file (`<question> -> <answer> (<who answered>)`, the last line for a question holding) and run it again, rather than editing the issue.

## 0.4.11

### Patch Changes

- [#63](https://github.com/Meito-ai/katana-sdlc-skills/pull/63) - `setup-factory-repo` and `clone-code-repos` now carry their own question rounds and no longer install `grilling` with them. A user-wide install no longer fails with `conflicts with unmanaged file '.claude/skills/grilling/SKILL.md'` when another skill manager already put `grilling` there. Nothing to do on upgrade: an apm-managed `grilling` they installed before stays where it is, and nothing else needs it.

## 0.4.10

### Patch Changes

- [#60](https://github.com/Meito-ai/katana-sdlc-skills/pull/60) - `clone-code-repos` now gets a teammate's machine into the team's shape from any clone of the factory repo:
  
  - It clones and moves repos into the team folder, the folder that holds the factory repo, from a plain clone or any worktree of a bare-clone one. Before, run from a worktree, it scanned and cloned inside the factory repo's own container.
  - It clones in the bare-clone layout every repo whose pointer carries `Bare-clone layout.`
  - It recognises a repo you already cloned through an SSH alias as the same repo, and offers a move instead of a duplicate clone.
  - A user-wide install now brings `grilling` too.

- [#60](https://github.com/Meito-ai/katana-sdlc-skills/pull/60) - `setup-factory-repo` now works end to end on apm 0.39:
  
  - `apm install -g setup-factory-repo@katana` installs `grilling` with it. On apm 0.39 a user-wide install skipped it, so the interview could not run on a clean machine.
  - Every bare-clone repo's pointer carries `Bare-clone layout.`, not only where a repo differs from the rest, so a teammate's `/clone-code-repos` recreates the layout.
  - The managed block says `../<dir>` is relative to the factory repo itself, its container in the bare-clone layout, and a rerun works from any worktree of it.
  - Pointers carry the real remote, such as `git@github.com:<org>/<repo>.git`, even when you reach GitHub through an SSH alias with an `insteadOf` rule. An alias no rule explains becomes a question in step 1 instead of being copied.
  
  Rerun `/setup-factory-repo` from inside your factory repo to rewrite its pointers.

## 0.4.9

### Patch Changes

- [#58](https://github.com/Meito-ai/katana-sdlc-skills/pull/58) - The `katana` marketplace now declares each skill's `version`, so installing or upgrading a skill with `apm install <skill>@katana` after a release no longer fails with "ref changed … This may indicate a ref swap attack". Nothing to do once this release is out. If an earlier upgrade hit that error, `apm install <skill>@katana --accept-ref-change` accepts the new release once.

## 0.4.8

### Patch Changes

- [#56](https://github.com/Meito-ai/katana-sdlc-skills/pull/56) - katana is now an apm marketplace, so you install it without editing `apm.yml`:
  
  - Register it once with `apm marketplace add Meito-ai/katana-sdlc-skills --name katana`, then install any skill by name: `apm install setup-katana-skills@katana`. `apm marketplace browse katana` lists them all, each with its description.
  - Without the marketplace, one line does the same: `apm install "Meito-ai/katana-sdlc-skills/src/skills/<path>#<tag>"`.
  
  Every install pins an exact release tag. Existing `apm.yml` entries keep working; you need to change nothing. To upgrade, run `apm marketplace update katana` and `apm install setup-katana-skills@katana`, then rerun `/setup-katana-skills`.

- [#56](https://github.com/Meito-ai/katana-sdlc-skills/pull/56) - `setup-katana-skills` now reads katana entries in all three forms an install writes (marketplace, one-line and `git:` subpath), adds the skills you pick in the same form as its own entry, and removes them in any form. Rerunning it is the upgrade path: it moves every installed katana skill to the tag it is pinned at itself, keeping each entry's form, so after `apm install setup-katana-skills@katana` one `/setup-katana-skills` brings the rest along. It now asks for apm 0.32.0 or later.

## 0.4.7

### Patch Changes

- [#54](https://github.com/Meito-ai/katana-sdlc-skills/pull/54) - `setup-factory-repo` now says where each run starts. The first run starts from the folder that holds your repos, with the skill installed user-scope (`apm install -g`). Every rerun starts from inside the factory repo, whose own `apm.yml` declares the skill. Before, its instructions also said never to run it from inside a repo.

- [#54](https://github.com/Meito-ai/katana-sdlc-skills/pull/54) - `setup-katana-skills` now knows `setup-factory-repo` and `clone-code-repos`. In a factory repo (an `AGENTS.md` with a `<!-- factory-repo:start -->` block) it now lists both, keeps them on a re-run and can remove them. Anywhere else it lists them as unavailable: install `setup-factory-repo` user-scope (`apm install -g`) and run it from the folder that holds your repos.

## 0.4.6

### Patch Changes

- [#52](https://github.com/Meito-ai/katana-sdlc-skills/pull/52) - - New skill `setup-factory-repo`: run it from the folder holding your team's git repos. It inventories them, settles every decision through `grilling`, shows one plan plus the new `AGENTS.md` for approval, then moves shared skills and docs into one factory repo, removes the copies from each child repo on its own branch, and commits both locally. Nothing is pushed. Implements the "Home Repo" pattern from aihero.dev.
  - New skill `clone-code-repos`: run it from a freshly cloned factory repo to place every repo it points at beside it, cloning missing ones and offering to move or re-clone any found elsewhere. Never pulls, pushes or deletes.

## 0.4.5

### Patch Changes

- [#49](https://github.com/Meito-ai/katana-sdlc-skills/pull/49) - - `build-up-spec` and `slice-spec` now offer to create `ready-for-agent` and `needs-info` when the team lacks them, as they already did for `Epic`, `needs-design` and the type labels. Publishing creates the offered labels you did not strike.
  - `setup-katana-skills` now reports which labels the chosen skills apply that the tracker lacks.

## 0.4.4

### Patch Changes

- [#46](https://github.com/Meito-ai/katana-sdlc-skills/pull/46) - `review-change`, `wsjf`, `outcome-framing`, `draft-issue`, `verify-change`, `draft-design` and
  `paas-pulumi-infra-setup` are shorter: every `SKILL.md` is now at most 1,500 words, so agents read less on
  every run. Their inputs, outputs and results are unchanged, and so is what they do, apart from the one
  change to `review-change` below.
  
  - What only some runs need moved into files beside each `SKILL.md`, read only when that case comes up:
    `review-change`'s re-review rules, `wsjf`'s cold start, `outcome-framing`'s rules for each epic type,
    `draft-issue`'s bug rules, `verify-change`'s mutation and evidence steps, `draft-design`'s formal-model
    step, and `paas-pulumi-infra-setup`'s live catalog, CI workflow and stack creation.
  - `review-change`'s reviewers now read their own axis's brief from `reviewers.md`, beside its `SKILL.md`,
    rather than having it pasted into their prompt.
  - `wsjf`'s guidance for callers on showing a result and writing a block back is now in `callers.md`.

## 0.4.3

### Patch Changes

- [#44](https://github.com/Meito-ai/katana-sdlc-skills/pull/44) - `implement-issue`, `build-up-spec`, `bug-intake`, `slice-spec`, `branch-shutdown` and
  `setup-katana-skills` are shorter: each `SKILL.md` is now at most 1,500 words, so agents read less on
  every run. What they do is unchanged.
  
  - The four flows that call atomic skills state once how a step binds its ports, by name in the run
    folder, and once that a `blocked` result stops the run. Their steps state only what differs.
  - What only some runs reach (an epic, a trivial change, resuming, a plain clone, the wiring for one
    picked skill) moved into files beside each `SKILL.md`, read only when that case comes up.
  - The run folder's files are renamed after the skill that writes them: `<run>/verify-change.md` in place
    of `<run>/verification.md`, `<run>/review-change-<n>.md` in place of `<run>/review-<n>.md`, and so on.
    A branch that `implement-issue` left mid-run under the old names should finish on the old version, or
    remove its `<git-dir>/katana/<branch>/` folder and restart.
  
  Otherwise nothing to do: your next `apm install` picks them up.

## 0.4.2

### Patch Changes

- [#42](https://github.com/Meito-ai/katana-sdlc-skills/pull/42) - `review-change`, `survey-area`, `reproduce-bug`, `restate-input`, `draft-slices`, `build-issue`,
  `visual-pr`, `bug-intake`, `slice-spec` and `implement-issue` keep their "adapted from" and licence
  credits in frontmatter `metadata` and the `LICENSE-*` files beside them, instead of in the skill body
  an agent reads on every run.
  
  Nothing to do: your next `apm install` picks them up.

- [#42](https://github.com/Meito-ai/katana-sdlc-skills/pull/42) - `address-findings`, `build-issue`, `check-ready`, `open-pr`, `review-change`, `wsjf` and the other atomic
  skills now state their port rule and their result rule in the same words, each followed by at most
  one sentence for the skill's own exception, such as `open-pr` writing its description when no PR can
  be opened. The rules themselves are unchanged.
  
  Nothing to do: your next `apm install` picks them up.

- [#42](https://github.com/Meito-ai/katana-sdlc-skills/pull/42) - `bug-intake`, `build-up-spec`, `setup-katana-skills` and `paas-pulumi-infra-setup` have shorter
  descriptions, at most 35 words each, so they fit the word budget that every katana skill now meets.
  
  Nothing to do: your next `apm install` picks them up.

- [#42](https://github.com/Meito-ai/katana-sdlc-skills/pull/42) - `review-change`, `address-findings`, `verify-change`, `wsjf`, `implement-issue` and the other skills
  this release touches now say what to do rather than what to avoid. A "never" is kept only for a hard
  guardrail, with what to do instead, such as `review-change` reviewing only in fresh contexts or `open-pr`
  leaving the merge to reviewers. Behaviour is unchanged.
  
  Nothing to do: your next `apm install` picks them up.

## 0.4.1

### Patch Changes

- [#40](https://github.com/Meito-ai/katana-sdlc-skills/pull/40) - `setup-katana-skills` writes a shorter `## Katana skills` block: only the always-on rules and your repo's
  facts. The lines that pointed at `issue-tracker`, `wsjf`, `slice-spec` and `implement-issue` are gone,
  since each skill's own description already says when to use it. Every subsection heading and every
  `Tracker:`, `Backlog:`, `WSJF scope:`, `Knowledge base:`, `Checks:` and similar line stays where the skills
  read it. Re-run `/setup-katana-skills` to shrink an existing block; the old one keeps working.

- [#40](https://github.com/Meito-ai/katana-sdlc-skills/pull/40) - Every model-invoked katana skill, from `address-findings` to `wsjf`, has a shorter description.
  
  - **About 30 words each, down from 50 to 95:** what the skill is, then one trigger per case it handles.
  - **Less context in every session:** a full install now loads about 770 words of descriptions instead
    of 1,720.
  - **No "or as the X step of an unattended run" trigger:** the flows call these skills by name.
  
  Nothing to do: your next `apm install` picks them up.

## 0.4.0

### Minor Changes

- [#27](https://github.com/Meito-ai/katana-sdlc-skills/pull/27) - `visual-pr` is now an **atomic skill**, and the atomic contract is written down in `AGENTS.md`: an atomic
  skill never asks you anything, never touches the tracker and never calls a flow, takes every input
  explicitly, writes only the output paths you pass it (its **ports**), and ends with one result: `done`,
  `decision needed` or `blocked`. CI fails when a skill in `src/skills/sdlc/atomic/` breaks it.
  
  - **New path:** `sdlc/atomic/visual-pr` (was `sdlc/flows/visual-pr`, and `sdlc/code-review/visual-pr`
    before that). **Rerun `/setup-katana-skills`**, or edit the path in your `apm.yml` by hand.
  - **New invocation:** `node <skill-dir>/scripts/cli.mjs write [--pr <number>]` reads the content on
    stdin and writes no file. The `--body <file>` option is gone.
  - **The PR must already exist.** `visual-pr` no longer opens one; open it, then write its description.
  - **Results:** the CLI prints `done: <PR url>`, or `blocked: <reason>` for missing content, a missing PR,
    a head that is not pushed, or a broken marker. Repair what it names and run it again.

- [#36](https://github.com/Meito-ai/katana-sdlc-skills/pull/36) - `implement-issue` now verifies and reviews the change with katana's own atomic skills instead of
  `code-review` from `mattpocock/skills`.
  
  - **The order is build, docs, verify, review.** `verify-change` runs your `Checks:` (with `Mutation:`
    and e2e evidence when recorded), then `review-change` reviews on Spec, Standards, Correctness and
    Security. While Important findings stay open, up to three rounds of `address-findings`, verify and
    re-review follow, then a final verification with evidence.
  - **It comes back to you at the design gate** when a finding needs a choice, and when Important
    findings outlast the third round, as _reconsider the approach_.
  - **The PR lists every finding left open**, and the final report's evidence and gaps, on every code
    host. On GitHub, `visual-pr` runs on the PR once it is open.
  - **A trivial change** gets the checks and one review round without the Spec axis. An Important
    finding left open stops it and names `/build-up-spec` or `/bug-intake`.
  - **The ledgers and reports live in `<git-dir>/katana/<branch>/`**, never in the working tree.
  
  **What you must do:** re-run `/setup-katana-skills`, which installs `verify-change`, `review-change`
  and `address-findings`. Until they are installed, `implement-issue` stops on its first step and names
  the missing one. `engineering/code-review` is no longer installed for it; an entry you already have
  stays.

- [#25](https://github.com/Meito-ai/katana-sdlc-skills/pull/25) - `setup-katana-skills` now rewrites old paths: every SDLC skill moved into `src/skills/sdlc/flows/` and the area folders are gone. The paas skills
  and `setup-katana-skills` keep their paths. The old paths do not exist at this release, so an `apm.yml`
  entry that pins one fails to install.
  
  **Rerun `/setup-katana-skills`.** It lists each entry at an old path with its new one, then rewrites
  it and sets its `ref:` to the release you pinned for setup. Or edit the paths by hand:
  
  | Old path | New path |
  |---|---|
  | `sdlc/branch-management/bare-clone-workflow` | `sdlc/flows/bare-clone-workflow` |
  | `sdlc/branch-management/branch-shutdown` | `sdlc/flows/branch-shutdown` |
  | `sdlc/code-review/visual-pr` | `sdlc/atomic/visual-pr` |
  | `sdlc/feature-management/outcome-framing` | `sdlc/atomic/outcome-framing` |
  | `sdlc/feature-management/issue-tracker` | `sdlc/flows/issue-tracker` |
  | `sdlc/feature-management/wsjf` | `sdlc/atomic/wsjf` |
  | `sdlc/feature-management/build-up-spec` | `sdlc/flows/build-up-spec` |
  | `sdlc/feature-management/slice-spec` | `sdlc/flows/slice-spec` |
  | `sdlc/feature-management/bug-intake` | `sdlc/flows/bug-intake` |
  | `sdlc/implementation/implement-issue` | `sdlc/flows/implement-issue` |

- [#29](https://github.com/Meito-ai/katana-sdlc-skills/pull/29) - `outcome-framing` is now an **atomic skill**: it never asks you anything, and `build-up-spec` is the one
  place the framing is approved and written.
  
  - **New path:** `sdlc/atomic/outcome-framing` (was `sdlc/flows/outcome-framing`). **Rerun
    `/setup-katana-skills`**, or edit the path in your `apm.yml` by hand.
  - **New invocation:** it takes `epic` (a file with the epic's title and description) and `output` (the
    path to write to), and optionally `answers`. It writes the framed title and card with the list of what
    changed to `output`, and only when it ends `done`.
  - **Results:** `done: <output>`, `blocked: <reason>`, or `decision needed` with a question, its options
    and a recommendation. It returns `decision needed` when the epic does not settle a node of the type
    tree, or states no beneficiary. Its verification round is gone.
  - **In `build-up-spec`:** a `decision needed` is shown in the preview with the framing as provisional.
    Your answer runs `outcome-framing` again, and nothing reaches the tracker before you publish.

- [#37](https://github.com/Meito-ai/katana-sdlc-skills/pull/37) - `implement-issue`, `build-up-spec`, `bug-intake` and `slice-spec` now run every step through an atomic
  skill, so an orchestrator can run each step on its own, unattended. The gates you see stay the same.
  
  - **Fourteen new atomic skills**: `check-ready`, `triage-design`, `draft-design`, `formal-model`,
    `record-adrs`, `build-issue`, `update-docs` and `open-pr` for `implement-issue`; `survey-area`,
    `restate-input`, `reproduce-bug`, `draft-prd`, `draft-issue` and `draft-slices` for the intake flows.
    Each takes its inputs as files, writes its outputs to the paths it is given, and ends `done`,
    `decision needed` or `blocked`.
  - **The templates moved**: the issue template, the EARS rules and the severity table now live in
    `draft-issue`, and the card and PRD templates in `draft-prd`.
  - **Upstream skills moved with the work**: `build-issue` now installs `tdd` and `diagnosing-bugs`, and
    `draft-design` installs `codebase-design`. `implement-issue` declares no upstream skill of its own.
  - **Three things look different**: the intake flows keep their files in a temporary folder that is
    removed when the run ends; a bug whose severity fits two levels arrives at the gate as a choice; and
    a bug given to `build-up-spec`, or a feature given to `bug-intake`, is turned away by `restate-input`.
  
  **What you must do:** re-run `/setup-katana-skills`, which installs the atomic skills each flow now
  calls and keeps one `mattpocock/skills` entry holding every path they declare. Until then, each flow
  stops before its first step and names the atomic skills that are missing.

- [#30](https://github.com/Meito-ai/katana-sdlc-skills/pull/30) - `wsjf` is now an **atomic skill**: it never reads or writes your backlog, and never asks you anything.
  `build-up-spec`, `slice-spec` and `bug-intake` fetch the reference items for it, show its scores in their
  preview and write the blocks back after their gate.
  
  - **New path:** `sdlc/atomic/wsjf` (was `sdlc/feature-management/wsjf`). **Rerun `/setup-katana-skills`**, or edit the
    path in your `apm.yml` by hand.
  - **New inputs:** the paths of the `targets` and `reference-items` files, the `level` (`epic` or
    `issue`), today's date, and `output`, the path to write the result to. An `overrides` file carries
    inputs you changed after seeing a score.
  - **Results:** `done: <output>`, the result file holding each target's inputs with rationales, rank and
    block, the problems it found (malformed, stale or past-dated references) and, on a cold start, proposed
    anchors with their scores. Or `blocked: missing reference items` when none is passed.
  - **Standalone `/wsjf` no longer writes scores back.** Backlog scores are written only by the three flows
    above.

### Patch Changes

- [#33](https://github.com/Meito-ai/katana-sdlc-skills/pull/33) - `address-findings` is a new atomic skill: it gives each open finding of a `review-change` ledger a fix commit, or
  an `answered` or `escalated` status with a reason. Nothing calls it yet; call it directly or from your
  own orchestrator.
  
  - **Decision-needed findings are escalated**, never fixed or answered, with the options and a recommendation.
  - **Verdicts are never touched**: only the reviewer closes a finding. A bundled dependency-free script
    writes the Status and Reason columns and refuses anything else.
  - **Writes the addressed ledger to the `output` path you pass**, never over the ledger it read, and
    stages only the files each fix changed.
  - **No ledger** means `blocked: missing ledger`.
  - **Needs `review-change`**, whose ledger it reads.

- [#36](https://github.com/Meito-ai/katana-sdlc-skills/pull/36) - `branch-shutdown` now removes a retired branch's katana run state in a plain clone:
  `<git-dir>/katana/<branch>/`, where `implement-issue` keeps its review ledgers and verification
  reports, and any parent folder that leaves empty. In a bare clone, removing the worktree already
  removes it.

- [#28](https://github.com/Meito-ai/katana-sdlc-skills/pull/28) - `implement-issue` and `build-up-spec` now record and use three more lines of the `## Katana skills` block.
  
  - `implement-issue` records `E2E:` and `Mutation:` beside `Checks:`, confirming them with you once. A repo with no such tool gets `none`.
  - When a design involves concurrency, distributed state, a protocol or a state machine whose invariants tests can't cover well, both skills ask you once whether to generate a formal model. On a yes they draft it in TLA+ (or the tool a `Formal model:` line names) and check it before the gate. A passing check adds an acceptance criterion per invariant, covered by a property test; a counterexample is told as steps in the code's words, shown at the gate, and the design revised before approval.
  - The gate states each invariant as one plain sentence with the harm it prevents, and shows the check's scope: bounds, assumptions and what it leaves out.
  - You are never asked which tool to use. Write a `Formal model:` line to replace the TLA+ default.

- [#34](https://github.com/Meito-ai/katana-sdlc-skills/pull/34) - `review-change` can now re-review. Pass `since` (the commit the previous round ran on) and `ledger`
  (the previous ledger, with the implementer's `Status` and `Reason` filled in).
  
  - **Only what changed**: it reviews `git diff <since>..HEAD` plus the ledger, never reports a finding
    already in it, and names the class of a bug rather than one line.
  - **Closes only what holds up**: a `fixed` finding closes only if the diff shows the fix, an `answered`
    one only if a validator accepts the reason. A finding with no status, or `escalated`, stays open.
  - **`blocked: since is not in history`** when `since` is not an ancestor of the current commit, and
    `blocked: missing ledger` when `since` comes without one, and `blocked: malformed ledger` when the script rejects it.
  - **New ledger check**: `ledger.mjs check --before <ledger> --after <ledger> --by review|implementer`
    fails, naming the finding, when a verdict, a round or any other column its author does not own
    changed, or when a finding went missing. Run it with `--by implementer` on the implementer's edit.

- [#32](https://github.com/Meito-ai/katana-sdlc-skills/pull/32) - New atomic skill `review-change`: reviews a committed change in one round and writes a findings ledger.
  Nothing calls it yet; call it directly or from your own orchestrator.
  
  - **Four axes**, side by side: Spec, Standards (including the accepted ADRs and those proposed on the
    branch), Correctness and Security. Each runs in its own fresh-context sub-agent, and every finding is
    confirmed by a fresh-context validator before it is reported. No sub-agents means
    `blocked: needs sub-agents`.
  - **Labels**: each finding is Important, Nit (five at most) or Pre-existing, and a finding whose fix
    needs a choice nobody settled is marked decision-needed. Style-only findings are dropped.
  - **Refuses stale input**: `blocked: verification is stale` when the `verify-change` report was not
    stamped with the current commit.
  - **Ledger**, written to the `output` path you pass and never to the previous round's ledger: one fixed
    block per finding, read and written by a bundled dependency-free script.
  - **Setup:** `/setup-katana-skills` offers it. Rerun it to install `review-change`.

- [#36](https://github.com/Meito-ai/katana-sdlc-skills/pull/36) - `setup-katana-skills` now installs what the new `implement-issue` calls.
  
  - Picking `implement-issue` also installs `verify-change`, `review-change` and `address-findings`.
  - Picking `address-findings` on its own also installs `review-change`, whose ledger it reads.
  - It no longer adds `engineering/code-review` to your `mattpocock/skills` entry.
  - It never removes a path your `mattpocock/skills` entry already holds, so a `code-review` you use
    yourself stays.

- [#31](https://github.com/Meito-ai/katana-sdlc-skills/pull/31) - New atomic skill `verify-change`: runs the repo's checks against a committed branch and writes a
  verification report stamped with the commit it ran on. Nothing calls it yet; call it directly or from
  your own orchestrator.
  
  - **Reads** the `Checks:`, `Mutation:` and `E2E:` lines of your katana block. It ends
    `blocked: missing Checks line` without a `Checks:` line, and `blocked: uncommitted changes` on a dirty tree.
  - **Report**, written to the `output` path you pass: the commit, each check's result, the surviving
    mutants when a `Mutation:` command is recorded, and, when you pass an `evidence` directory, each
    user-visible criterion's e2e evidence, saved there as `<AC id>.<ext>`, or its gap and the reason.
  - **Ends `done`** whatever the report holds: a failing check, a surviving mutant or a missing piece of
    evidence is recorded, not a stop.
  - **Setup:** `/setup-katana-skills` offers it. Rerun it to install `verify-change`.

## 0.3.0

### Minor Changes

- [#23](https://github.com/Meito-ai/katana-sdlc-skills/pull/23) - `build-up-spec`, `slice-spec`, `bug-intake`, `wsjf` and `implement-issue` now need `issue-tracker`, a new
  skill that holds every tracker read and write they make. **Rerun `/setup-katana-skills`** after
  upgrading: it adds `issue-tracker` to your `apm.yml` and a `### Issue tracker` subsection to your
  `## Katana skills` block. If you already file into Linear or GitHub, your `Backlog:` or `WSJF scope:`
  line settles the tracker, so you are not asked to choose it again.

### Patch Changes

- [#23](https://github.com/Meito-ai/katana-sdlc-skills/pull/23) - `implement-issue` now opens a merge request when your `origin` is on GitLab, instead of handing back
  the branch to paste. The description carries the link text your tracker's adapter gives for that code
  host, and ends with `Close <id> on merge` where merging cannot close the item (a Jira issue, or a
  GitHub issue from a GitLab merge request). If the merge request cannot be opened, it reports the
  failing command and hands back the branch, its base and the description.

- [#23](https://github.com/Meito-ai/katana-sdlc-skills/pull/23) - `issue-tracker` is a new skill that lets the SDLC skills run on Jira Cloud and GitLab as well as Linear
  and GitHub. It defines one contract of eleven operations (fetch, search, create, update, comment,
  labels, the epic's PRD, close as duplicate, the frontier of unblocked work, and the PR link) and ships
  an adapter per tracker:
  
  - **Jira Cloud**, through the Atlassian Rovo MCP server: an epic is a native Epic issue with its
    slices as children, and blockers are "is blocked by" links.
  - **GitLab Free and Premium**, through `glab`: Premium uses native epics and blocking links; Free
    marks an epic with an `Epic` label and writes blockers as `Blocked by:` lines.
  - **Any other tracker**: `/setup-katana-skills` writes an adapter for it from your description.
  
  Where a tracker lacks an operation, the adapter falls back to text (`Blocked by:` and `Part of` lines,
  a `# Spec` section for the PRD), and the preview shows it before anything is written. A preview also
  warns when a body exceeds the tracker's limit, such as Jira's 32,767 characters.

- [#23](https://github.com/Meito-ai/katana-sdlc-skills/pull/23) - `build-up-spec`, `slice-spec`, `bug-intake` and `implement-issue` no longer ask where your knowledge
  base lives. They read the `Knowledge base:` line, then what `AGENTS.md` / `CLAUDE.md` says, then a
  `docs/` directory, and carry on without one when none exists, saying so. `/setup-katana-skills` writes
  the line from what it finds.

- [#23](https://github.com/Meito-ai/katana-sdlc-skills/pull/23) - `setup-katana-skills` now asks which tracker the repo uses. It proposes one from your `origin`, your
  connected MCP servers and the CLIs on your machine, runs that tracker's check before recording it
  (showing the failing command if it fails), and asks the tier on GitLab. On a public repo it offers to
  keep the `Tracker:`, `Backlog:` and `WSJF scope:` lines in a local file git ignores, such as
  `CLAUDE.local.md`, so your committed `AGENTS.md` never names your tracker's teams or projects; the
  skills then read and write those lines there, and stop to ask before writing one into a committed file.

## 0.2.5

### Patch Changes

- [#21](https://github.com/Meito-ai/katana-sdlc-skills/pull/21) - `build-up-spec` now checks the draft before it shows you the preview. It re-reads each statement of the problem, the implementation decisions and the testing seams against its source, and checks the decisions against your knowledge base's release and compatibility rules. The preview lists every correction it made, and asks you about any correction that would change a decision you already accepted. Grilling also covers a new **Rollout** branch: what existing users must change, install or rerun once the work ships, and the release impact that follows from it.

- [#21](https://github.com/Meito-ai/katana-sdlc-skills/pull/21) - `build-up-spec` now asks you things in two places only: the grilling rounds and the final preview.
  
  - The questions it used to ask while exploring (a duplicate match, where to file the item, where the knowledge base lives, whether design is deferred) now arrive in the first grilling round, numbered and with a recommended answer, along with the facts it derived for you to strike.
  - Requirements, seams and the outcome framing are drafted without stopping. You check the whole item once in the preview, which opens with what needs your judgement: grounding corrections, what the framing changed, open placeholders, and labels it offers to create. Publishing creates the labels you did not strike. An edit goes back to the step that owns it.

- [#21](https://github.com/Meito-ai/katana-sdlc-skills/pull/21) - `outcome-framing` skips its verification round when a calling skill says the epic is still being drafted. It hands its rewrite back unverified, and you check it in that skill's preview (`build-up-spec`'s, for example). Running `outcome-framing` yourself is unchanged.

- [#21](https://github.com/Meito-ai/katana-sdlc-skills/pull/21) - `wsjf` shows its score in a calling skill's preview in a compact form: one line with the score, the rank and the four inputs, then one line of reasoning per input. The ranked table is shown on request.
  
  - When the backlog has too few scored items to compare against, the anchors `wsjf` scores for comparison now appear in the same preview, instead of in a separate round of questions. Publishing writes their scores too.
  - An anchor with no stated goal or scope is flagged as weak, and the rank is marked provisional.

## 0.2.4

### Patch Changes

- [#19](https://github.com/Meito-ai/katana-sdlc-skills/pull/19) - `build-up-spec`, `bug-intake` and `slice-spec` no longer ask you to accept the WSJF score separately before their own preview. `wsjf` hands the score back unverified to a skill that is still drafting the item, and that skill's preview (its draft confirmation, for `bug-intake`) shows each input with its reason and the rank, where you accept or edit it with the rest. Running `wsjf` yourself is unchanged: it still asks before writing to the tracker.

## 0.2.3

### Patch Changes

- [#15](https://github.com/Meito-ai/katana-sdlc-skills/pull/15) - `implement-issue` is a new skill that takes one issue to an open PR. Run `/implement-issue <issue>`, or
  ask the agent to pick an issue up. It reads the issues `build-up-spec`, `slice-spec` and `bug-intake`
  publish, from Linear, from GitHub, or pasted as text:
  
  - **Triages the design.** `Design: settled` goes straight to the build. `Design: needed` (a design
    placeholder, a testing seam that no longer reaches the behaviour, or a new decision) is drafted into
    the issue, and into architecture decision records (ADRs) where your repo keeps them, then waits for
    your approval before any code is written or anything is published. ADRs follow your repo's criteria,
    or Spotify's when it states none.
  - **Builds test-first** at the issue's testing seams with `tdd`, or `diagnosing-bugs` for a bug, then
    reviews the change against the issue with `code-review`.
  - **Brings your docs up to date** and opens the PR with `visual-pr` when it is installed, with a
    closing reference and the triage verdict.
  - **Builds a small epic directly.** An epic with no sub-issues that one session can finish is built as
    one issue, its PRD's requirements as the criteria; a larger one goes to `/slice-spec`.
  - **Routes the rest.** An epic with sub-issues offers its unblocked ones to pick from, highest WSJF
    first; an issue with an open blocker stops unless you stack it on the blocker's branch; one with
    incomplete criteria stops; a trivial change described in text (a typo, a dependency bump) takes a
    short path; any other text goes to `/build-up-spec` or `/bug-intake`.
  
  It needs `tdd`, `code-review`, `codebase-design` and `diagnosing-bugs` from `mattpocock/skills`
  >= v1.3.2. Install it with `/setup-katana-skills`, which adds them.

- [#15](https://github.com/Meito-ai/katana-sdlc-skills/pull/15) - `setup-katana-skills` offers `implement-issue`, and gives your `## Katana skills` block an
  `### Implementation` subsection with a `Checks:` line: the typecheck, single-test-file and full-suite
  commands it runs. It also writes one direct `mattpocock/skills` entry in your `apm.yml` that lists every
  upstream skill your chosen katana skills need; without it, apm keeps only one skill's subset and
  silently drops the others. Re-run `/setup-katana-skills` to pick this up.

## 0.2.2

### Patch Changes

- [#12](https://github.com/Meito-ai/katana-sdlc-skills/pull/12) - `wsjf`, `slice-spec` and `build-up-spec` now name backlog items as epics, issues and tasks throughout,
  instead of user and tech stories. An issue gets a WSJF score when it passes `wsjf`'s **value test**
  (formerly the story test): if it shipped alone, would someone gain measurable value? Product, tech and
  compliance issues and bug fixes are ranked in one set. Nothing changes in how items are scored; re-run
  `/setup-katana-skills` to pick up the same wording in your `## Katana skills` block.

- [#12](https://github.com/Meito-ai/katana-sdlc-skills/pull/12) - `bug-intake` is a new user-invoked skill (`/bug-intake <report>`) that turns a bug report (free text,
  a tracker item or a URL) into an issue one agent session can fix, in `slice-spec`'s issue template:
  
  - **Checks first.** It searches the tracker for duplicates and the code for behaviour that already
    works, and lets you refine, link, mark as duplicate, close or carry on.
  - **Reproduces.** It reports the bug as confirmed (with the code path), failed, or insufficient detail.
    A confirmed bug becomes a `ready-for-agent` issue: the reproduction, the fixed behaviour, the seam the
    failing test attaches at, and EARS criteria.
  - **Rates severity.** The issue opens with a `Severity:` line (Critical, High, Medium or Low, with the
    bug's reach), which `wsjf` scores from. A Critical bug is flagged to fix now.
  - **Asks the reporter.** Otherwise the issue is labelled `needs-info` and gets triage notes with
    specific questions; `/bug-intake <issue>` resumes from them once the reporter answers.
  
  It applies only `ready-for-agent`, `needs-info` and your team's `bug` label, and writes nothing to the
  repo but the `Knowledge base:` and `Backlog:` lines, when it has to ask for them. It needs
  `slice-spec` and `wsjf`; install it with `/setup-katana-skills`.

- [#12](https://github.com/Meito-ai/katana-sdlc-skills/pull/12) - `build-up-spec` now sends a bug report to `/bug-intake` instead of `diagnosing-bugs`, and
  `setup-katana-skills` offers `bug-intake`, picks `slice-spec` and `wsjf` with it, and adds a
  `/bug-intake` line to the `### Backlog items` subsection of the Katana skills block. Re-run
  `/setup-katana-skills` to add it.

- [#13](https://github.com/Meito-ai/katana-sdlc-skills/pull/13) - `build-up-spec` lets a product owner leave the design to the engineer who builds the item. Say that
  design is for the engineer (or answer the one question the skill asks a product owner), and the run:
  
  - **Skips the design.** Grilling leaves out the Interfaces branch, and the item keeps
    `[add testing seams]`, `[add implementation decisions]` (epic) and `[add key interfaces]` (issue) as
    placeholders.
  - **Holds the item back from agents.** It is published `needs-design` instead of `ready-for-agent`.
    When your team has no `needs-design` label, the skill offers once to create it.
  - **Hands over to the engineer.** The run ends with `/build-up-spec <item>`. The engineer refines the
    item in place, fills in the design, and `needs-design` comes off; an issue then gets
    `ready-for-agent`.
  
  A run where you don't defer the design labels items exactly as before.

- [#12](https://github.com/Meito-ai/katana-sdlc-skills/pull/12) - `build-up-spec` and `slice-spec` no longer guess where your knowledge base is from `README` and
  `docs/`. When neither `AGENTS.md` / `CLAUDE.md` nor the `Knowledge base:` line in your
  `## Katana skills` block says, they ask, and record the answer as that line. They also stop reading
  label renames from `docs/agents/triage-labels.md`: if you rename `ready-for-agent` or `needs-info`,
  say so in `AGENTS.md` / `CLAUDE.md` or your knowledge base.

- [#13](https://github.com/Meito-ai/katana-sdlc-skills/pull/13) - `slice-spec`, `visual-pr` and `build-up-spec` now credit `mattpocock/skills` in their frontmatter
  `metadata:`. `slice-spec` and `visual-pr` name the upstream skill each is adapted from (`to-tickets`
  and `pr`, at v1.3.1) and its MIT licence; `build-up-spec` names the `grilling` skill it requires.
  Nothing changes in how the skills run.

- [#13](https://github.com/Meito-ai/katana-sdlc-skills/pull/13) - `slice-spec` now stops on an epic labelled `needs-design`, before drafting any slice, and names
  `/build-up-spec <epic>` as the next step: the epic's design still needs an engineer.

- [#12](https://github.com/Meito-ai/katana-sdlc-skills/pull/12) - `wsjf` now scores a bug fix from its severity, rather than classifying it as product, tech or
  compliance. The `Severity:` line that `bug-intake` writes (Critical, High, Medium or Low) sets risk
  reduction, the bug's reach sets value, and whether users hit it today sets time criticality. For a bug
  without that line, `wsjf` asks you for the level and the reach.

## 0.2.1

### Patch Changes

- [#8](https://github.com/Meito-ai/katana-sdlc-skills/pull/8) - `setup-katana-skills` now always writes the `## Katana skills` block into `AGENTS.md`, creating the
  file when missing, so agents other than Claude Code see it as well. It also writes the block into
  `CLAUDE.md`, unless that file references `AGENTS.md` (an `@AGENTS.md` import or a plain mention), in
  which case `CLAUDE.md` is left alone. `build-up-spec` and `paas-pulumi-infra-setup` write their lines to the same files.
  `mattpocock/skills` is now pinned at `^1.3.2`, both for this repo and in `build-up-spec`'s `apm.yml`.

- [#8](https://github.com/Meito-ai/katana-sdlc-skills/pull/8) - `setup-katana-skills` handles more of what a real repo already has:
  
  - **Per-path upstream pins.** Entries like `mattpocock/skills/skills/<category>/<name>#<ref>` do not
    override the upstream a katana skill declares, so apm installed a second copy and deployed the same
    skill twice. Setup now detects them and offers to convert them into one `git:` entry with a
    `skills:` list, at a release tag that satisfies the declared range.
  - **Same-name local skills.** A local skill (e.g. `.apm/skills/branch-shutdown`) with the same name as a
    katana skill blocked the katana copy: apm kept the old deployed files as user-edited. Setup now offers
    to remove the local skill, its directory, and its deployed output before installing.
  - **Verified install.** Step 5 now ends with `apm install --frozen` exiting 0, one lock package per
    upstream, and no lock entry left for a removed skill. When a check fails, setup regenerates the lock
    and warns that its diff will be large. The report includes the result.
  - **Bootstrap line.** The `### Worktrees` bootstrap sentence can name files to symlink from a sibling
    worktree, and a condition on a copy.

## 0.2.0

### Minor Changes

- [#2](https://github.com/Meito-ai/katana-sdlc-skills/pull/2) [`e3c1ed9`](https://github.com/Meito-ai/katana-sdlc-skills/commit/e3c1ed9afcdd11366a6b4630d54ae7365a38e2b4) Thanks [@nasushkov](https://github.com/nasushkov)! - Publish the first two skills: `bare-clone-workflow` and `branch-shutdown`.

  `bare-clone-workflow` sets up and manages bare-clone worktree layouts — a container directory holding
  `.bare` with one sibling worktree per branch. It ships `scripts/bare-clone-init.sh`, which now also
  records `refs/remotes/origin/HEAD` and creates `<container>.code-workspace`, and it defaults the first
  worktree to the remote's default branch instead of assuming `main`. In-place conversion of an existing
  clone lives in `reference.md`.

  `branch-shutdown` retires a merged or abandoned branch. It fetches from the remote before judging
  anything, requires the local and remote tips to agree, asks GitHub for the PR state, and recognises
  squash- and rebase-merges via `git cherry` so the common merge mode is not reported as unmerged. It
  lists the untracked and ignored files a worktree removal would destroy before asking to proceed, and
  it accepts several branches at once, gating all of them before deleting any.

  Both skills are repo-agnostic: the default branch, the layout (bare-clone or plain clone) and the VS
  Code workspace file are all detected, and per-worktree bootstrap defers to the host repo's own
  `AGENTS.md`.

  `AGENTS.md` now points at these skills instead of carrying its own copies of the two procedures.

- [#6](https://github.com/Meito-ai/katana-sdlc-skills/pull/6) [`c71aedb`](https://github.com/Meito-ai/katana-sdlc-skills/commit/c71aedba9259fae9ce5f523ca1f183a4efe30bca) Thanks [@nasushkov](https://github.com/nasushkov)! - Publish `build-up-spec` and `slice-spec`, which together replace `to-spec` and `to-tickets` from
  `mattpocock/skills`.

  `build-up-spec` (user-invoked) shapes an idea, a raw backlog item or nothing at all into an epic or an
  issue:

  - It explores the repo and its knowledge base, and searches the tracker for duplicates.
  - It enriches the input with sourced facts only; every gap becomes a placeholder.
  - It grills you on the scope, then writes requirements in EARS, each one false today.
  - It calls `outcome-framing` for epics, and `wsjf`.
  - It publishes after one preview. An epic is a parent issue labelled `Epic`, with an attached PRD
    document on Linear (on GitHub the PRD goes in the issue body). An issue gets `ready-for-agent`.
  - Existing items are refined in place.

  `slice-spec` adapts `to-tickets`' tracer-bullet slicing (MIT): every slice lists the PRD
  requirements it covers, and an uncovered requirement stops publishing. It writes EARS acceptance
  criteria, each under the testing seam that verifies it, scores the slices that are stories with `wsjf` (tasks inherit), and publishes sub-issues
  with native blocking links.

  Also in this release:

  - `wsjf` recognises issues labelled `Epic` as epics, and scores several targets in one round.
  - `setup-katana-skills` installs the dependencies and asks for `Knowledge base` and `Backlog` lines.
  - `validate-skills` rejects a skill `apm.yml` that declares this repo, because the transitive copy
    overwrites the local one.

- [#5](https://github.com/Meito-ai/katana-sdlc-skills/pull/5) [`ed616a5`](https://github.com/Meito-ai/katana-sdlc-skills/commit/ed616a59cbb3f6d12505d55a7939ecfd4416abae) Thanks [@nasushkov](https://github.com/nasushkov)! - Publish `outcome-framing`, a refinement skill for epics. It classifies an epic as product, tech or
  compliance and on the Input → Activity → Output → Outcome → Impact ladder, flags prescriptive language
  in the title, and rewrites the title and description around a success measure: a KPI for product
  epics, a fitness function or DORA metric for tech epics, and obligation + deadline + evidence for
  compliance epics. Unknowns become placeholders, never invented numbers. One round of user verification
  per input; other skills can call it and read its fixed output block.

- [#4](https://github.com/Meito-ai/katana-sdlc-skills/pull/4) [`4839393`](https://github.com/Meito-ai/katana-sdlc-skills/commit/4839393a9bf8b929bc52f5498bcdb783f1c81950) Thanks [@nasushkov](https://github.com/nasushkov)! - Publish `paas-pulumi-infra-setup`, the first `paas-*` skill (user-invoked).

  It interviews the user and scaffolds the infrastructure layer of a home-grown PaaS as a Pulumi
  TypeScript program: server groups (count and size per stack), a private network, firewalls and static
  IPs on one of ten providers (AWS, Azure, Google Cloud, Alibaba Cloud, DigitalOcean, Hetzner, Linode /
  Akamai, OVHcloud, UpCloud, Hostinger through Pulumi's Terraform bridge), as a dedicated workspace
  package or a folder. It writes the stacks, unit tests, an optional GitHub Actions workflow (PR preview
  gate, deploy on merge, manual production) and a runbook, wires the optional Pulumi MCP server and extra
  Pulumi skills with apm, and never deploys or commits. A dependency-free `detect.mjs` reads the repo's
  shape. It depends on `pulumi-overview`, `pulumi-best-practices` and `pulumi-component` from
  `pulumi/agent-skills` >= v2.0.0, declared in the skill's own `apm.yml`.

  A skill that invokes upstream skills now declares them in its own `apm.yml`: a subpath install reads
  that file, not the root one. `scripts/sync-apm-version.js` keeps these per-skill manifests at the
  package version.

- [#5](https://github.com/Meito-ai/katana-sdlc-skills/pull/5) [`0fdc537`](https://github.com/Meito-ai/katana-sdlc-skills/commit/0fdc5375da9e680799c013e1d8723f5da54ddcb3) Thanks [@nasushkov](https://github.com/nasushkov)! - Group the SDLC skills under `src/skills/sdlc/<category>/`: `branch-management/` holds
  `bare-clone-workflow` and `branch-shutdown`, `code-review/` holds `visual-pr`, and
  `feature-management/` holds `outcome-framing`. Install subpaths change accordingly (e.g.
  `src/skills/sdlc/branch-management/branch-shutdown`); update any `apm.yml` entry that references the old
  `src/skills/<name>` path. Deployed paths (`.claude/skills/<name>/`, `.agents/skills/<name>/`) are
  unchanged, and `setup-katana-skills` already uses the new paths.

- [#6](https://github.com/Meito-ai/katana-sdlc-skills/pull/6) [`3889944`](https://github.com/Meito-ai/katana-sdlc-skills/commit/38899441e8242741584a6f88c6a4d57e76ce9d15) Thanks [@nasushkov](https://github.com/nasushkov)! - Publish `visual-pr` and `setup-katana-skills`.

  `visual-pr` writes the PR description a reviewer reads first: a visual of the change, before/after
  evidence, and merge danger (one-way or two-way door, blast radius), inspired by the
  [`pr` skill](https://github.com/mattpocock/skills/tree/v1.3.1/skills/engineering/pr) in
  `mattpocock/skills` (MIT). It keeps them in one block between `katana:visual-pr` markers, stamped with
  the PR head sha, and refreshes it in place after every push; text outside the block is left alone. Its
  dependency-free `.mjs` CLI ships inside the skill and rejects content that breaks the contract: missing
  sections, an undrawable Mermaid fence, or a block over its caps. A consumer needs `gh` and Node.js >= 20
  on the machine but no `package.json`.

  In Claude Code, its `scripts/hook.mjs` runs as a `PostToolUse` hook on `Bash`: after a `gh pr create` or
  `git push`, it reminds the agent when the PR's stamp is not `HEAD`, since model invocation alone tends to
  skip the refresh. `setup-katana-skills` offers to add it to `.claude/settings.json`.

  `setup-katana-skills` (user-invoked) detects the katana skills a repo already has, offers the rest,
  installs the picks with apm at its own `ref`, converts the clone to the bare-clone layout when
  `bare-clone-workflow` is picked, and wires each skill into `CLAUDE.md` / `AGENTS.md` as one
  marker-delimited `## Katana skills` block. It never commits.

- [#5](https://github.com/Meito-ai/katana-sdlc-skills/pull/5) [`1843ebc`](https://github.com/Meito-ai/katana-sdlc-skills/commit/1843ebc8435d44e0010559044cccab17dba01585) Thanks [@nasushkov](https://github.com/nasushkov)! - Publish `wsjf`, which scores and ranks epics and stories (user stories and tech stories) by Weighted Shortest Job First:
  Cost of Delay = (User/Business Value + Risk Reduction/Opportunity Enablement) × Time Criticality,
  divided by Size, every input a Fibonacci value judged against already-scored items. A cold start
  calibrates 3–5 anchors with the user; a single-issue mode ranks one target, a backlog mode re-scores a
  set. The arithmetic, validation, ranking and block edits live in a dependency-free
  `scripts/wsjf.mjs`; scores are stored as a `<!-- katana:wsjf:v1 -->` block in each item's description
  and written back after one round of verification. `outcome-framing` now carries that block through a
  rewrite, and `setup-katana-skills` wires a default WSJF scope.
