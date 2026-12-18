---
name: draft-spec
description: "Draft an epic's card and PRD, or one agent-sized issue, with EARS criteria, its design sections and a label plan, every statement grounded against its source. Use when an item needs its spec written."
---

# Draft spec

Write one backlog item at `level`:

- **`issue`**: one agent-session slice ([issue-template.md](issue-template.md)), drafted from `decisions`,
  a `reproduction` (bug), or one approved `slice`.
- **`epic`**: multi-session work as card + PRD ([templates.md](templates.md)); read [epic.md](epic.md).

Write criteria/requirements in [EARS](ears.md), including its recovery walk. Ground every statement in an input; mark gaps with
placeholders (`[add bound]`, `[add baseline]`, …). Caller publishes.

## Inputs

Text inputs accept inline text or a file path.

- **`level`** (required): `issue` or `epic`.
- **`decisions`** (required): `<question> -> <answer> (<who answered>)` lines; last line wins,
  `(provisional)` holds until a person answers. Normalized published Markdown (unwrap one fence, unescape
  `\` before punctuation).
- **`area-notes`** (optional): `survey-area` output.
- **`restatement`** (optional): caller's restatement of the idea or bug report.
- **`sources`** (optional): paths to supporting docs (logs, screenshot notes, support threads).
- **`current`** (optional): existing issue or epic card being redrafted.
- **`current-prd`** (optional, epic only): existing PRD of the epic (keeps `R` numbers).
- **`reproduction`** (optional, issue only): `reproduce-bug` report (marks issue as a bug).
- **`triage-notes`** (optional, issue only): `reproduce-bug` triage notes; with non-`confirmed` report,
  uses the unconfirmed form.
- **`slice`** (optional, issue only): one approved `draft-slices` entry (mutually exclusive with
  `reproduction`).
- **`parent-prd`** (optional, issue only): parent epic's PRD.
- **`links`** (optional, issue only): first line `Epic: <epic link> · Spec: <PRD link>` (appends
  `· Covers: …`).
- **`adrs`** (optional): paths to accepted ADRs.
- **`design-context`** (optional): an approved technical draft, supplied inline or as a file path.
  Excludes `deferred=yes` and the `design` port.
- **`deferred`** (optional): `yes` to defer design; default `no`.
- **`type`** (optional): `product`, `tech`, `compliance`, or (issue only) `bug` (bugs always `bug`; slices
  none).
- **`epic-label`** (optional, epic only): `no` if epics use a native type instead of `Epic` label; default
  `yes`.
- **`current-labels`** (optional): comma-separated current labels (empty if new).
- **`available-labels`** (optional): comma-separated available labels; enables label planning.
- **`label-map`** (optional): `<katana name>=<label>,…` custom label mapping.

## Outputs

- **`output`** (required): path for the issue (title on line 1, then body) or epic card ([epic.md](epic.md)).
- **`prd`** (optional; required for `epic`, forbidden for `issue`): path for the PRD.
- **`design`** (optional; required unless `deferred=yes` or `design-context` supplied): directory for `draft-design` (`design.md`,
  optional `model/`) when the caller wants a draft it does not approve first. Open choices, alternatives and proposed ADRs stay there for the caller.

Inline above the result line: `Labels:` JSON (`add`, `remove`, `missing`) when `available-labels` was
passed; `Report:` grounding corrections, open placeholders (each `[add <path> recovery]` named with its own
recommendation), and PRD amendments (`none` when empty).

Writes its ports only on `done`, overwriting any file there, and no other file. Pipe text to `labels.mjs`
on stdin; clean up anything `draft-design` wrote into `design` unless ending `done`.

## Results

Last line of the reply is exactly one result:

- `done`: `done: <output>` (epic's PRD at `prd`).
- `decision needed`: writes nothing; ends with:

  ```
  Options: <option A> | <option B>
  Recommendation: <option> - <why>
  decision needed: <question>
  ```

  Raised only for: a bug fitting two [severity](severity.md) levels (recommend from reproduction), or
  `draft-design`'s formal-model question forwarded verbatim. Caller adds answer to `decisions` and reruns.
- `blocked`: `blocked: <reason>`, checked in order before drafting: `missing <input>` (incl. `output`),
  `conflicting design inputs`, `invalid design context`, `level is malformed`, `missing prd`, `missing design`, `output overwrites <input>`,
  `<input> is for level <level>`, `reproduction and slice both passed`, `decisions is malformed`, or
  `draft-design: <reason>`.

## Steps

1. **Read.** Validate inputs/preconditions. Derive scope from `slice`, or from `decisions`, `restatement`,
   and `reproduction`. With `reproduction`, read [bug.md](bug.md).
2. **Body.** For `epic`, follow [epic.md](epic.md) and [templates.md](templates.md). For `issue`, fill
   [issue-template.md](issue-template.md) in glossary terms from `area-notes`: make the description
   self-contained per its clarity rules (plain-language problem, who is affected, and intended outcome
   before technical details; affected stages, warning details, order-dependent sequences and existing vs
   proposed interfaces when the inputs call for them, while keeping simple standalone issues concise);
   append `· Covers: <Rs>` to `links`; cite every covered `R` (`AC2 (R5)`); assign next free `R` number
   for new behaviour absent from `parent-prd` (log as amendment); prefactoring slices state `(guard)`
   criteria + observable unblocking change; list excluded sibling slices in `## Out of scope`. When an
   input carries `## Repository scope`, carry it per [scope.md](scope.md).
3. **Design.** Follow exactly one instruction from the caller. Multiple sources (including a
   `design` port alongside deferral or context) end `blocked: conflicting design inputs`.
   - `deferred=yes`: write placeholders (`[add key interfaces]` or `[add implementation decisions]`,
     and `[add testing seams]`). Skip drafting and modelling.
   - `design-context`: merge the approved draft as below without invoking another skill.
     Anything else, such as a design triage report, or missing coverage ends
     `blocked: invalid design context`.
   - `design` directory: the caller requests a draft. Run `draft-design` with `level`, `item`
     (step 2 scope and criteria with any existing design, `slice` or `reproduction`), `prd`
     (`parent-prd` or `current-prd` when passed), `area-notes`, `adrs`, `decisions`,
     `output=<design>/design.md`, `model=<design>/model/`. Forward `decision needed` verbatim.
     On failure end `blocked: draft-design: <reason>`. Nobody has approved this draft: end each
     `## Key interfaces` and `## Testing seams` line it adds with `(agent-chosen; prior art: <what it
     follows>)`; a seam's own `prior art:` field does not replace the marker. Text already in `slice`
     or `current` keeps its wording.

   For either draft source merge interfaces, coupling, artifact lifecycle, seams, rollout and new criteria (omit `## Alternatives`). Keep approved
   slice seams binding and leave extra seams as open choices. Unless deferred, cover every
   issue AC except `Repo DoD` with a seam. Preserve IDs and align draft references to the final criteria.
4. **Labels.** If `available-labels` was passed, pipe text (issue body, or card + PRD) to `labels.mjs`:
   ```bash
   node <skill-dir>/scripts/labels.mjs plan --level <level> --deferred <yes|no> --ui-design <yes|no> \
     [--epic-label <yes|no>] [--type <type>] --current <current-labels> --available <available-labels> \
     [--map <label-map>] --text - <<'TEXT'
   <the text>
   TEXT
   ```
   `--ui-design yes` when last `Does this need a UI design?` answer is `needed` (not `settled (<link>)` or
   `none`) and, for a slice, its entry has `UI: yes`. `--epic-label` is epic-only. Only a designer removes
   `needs-ui-design`.
5. **Ground & write.** Re-read every statement against its source (especially current behaviour / problem)
   and check decisions against knowledge-base rules in `area-notes` (especially release/compatibility). For
   issues, verify the draft stands on its own without a parent spec (covering only what the inputs raise,
   with no invented stages, warnings or requirements). Fix and log misquotes in `Report:`; report conflicts
   with settled decisions as questions without changing them. Done when every statement has been re-read
   against its source. Write `output` (and `prd` for epics), return `Labels:` and `Report:` inline, end
   `done: <output>`.
