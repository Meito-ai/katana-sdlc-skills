# MEI-347 verification handoff

The [two preview commands](../contributing/evals.md#preview-reconcile-and-resume) use the original
[MEI-346 baseline and patches](https://github.com/Meito-ai/katana-sdlc-skills/pull/154).
Run them again on the integrated changes. The first comparison uses synthetic cache records. The follow-up
below uses real subscription trials and the shared ledger.

## After the timeout recovery fix

The [recovery procedure](../contributing/evals.md#recover-a-settled-subscription-timeout) was
tested with synthetic charges only. The real missing charge below still has no verified amount.
The policy file participates in every evidence fingerprint. The corrected revision preserves the
original evidence but matches **zero** of the ten prior passes. Model-free previews now show
33 fresh build trials ($21.33111) or 331 combined trials ($36.60111, including the build).
Both previews block new spending. No live trials were repeated.

### Investigation of the four mixed results

Compared Git archives of the epic baseline `81bd7c9d`, the pre-change base `7b3a7df` and
the live revision `cc5ca57`. The four scenarios had identical setup, step grader and final
grader functions. Shipped skills, interview grading and the order fixture were unchanged.
An offline runner captured the inputs through each failing step, eight calls per revision
(1 build, 3 interview, 3 build-to-PR, 1 third path). It used fixed fake replies, a synthetic
first interview round and stops in place of step grading. Prompts, Claude flags, skill paths,
deployed files, shims and non-Git fixture contents matched after normalizing temporary roots
and generated Git IDs. The live report records six Sonnet contract failures at the expected
grader assertions. **No MEI-347 execution regression was reproduced.** This comparison cannot
reconstruct missing model-generated files or measure the frequency of nondeterministic failures.

| Scenario | What the evidence establishes | MEI-348 follow-up |
| --- | --- | --- |
| Stateful build summary | The original `namesRuleAndSteps` rejected the saved repeat and restart failure records, too. The required diagnostics were absent from those records. No earlier live failure was found for this scenario. | Retain generated tests and raw JUnit to distinguish missing diagnostics from reporter truncation. |
| Interview handoff | The original grader rejects a synthetic Q8 repeating Q3 with the same diagnostic. The earlier Sonnet trials at `781358ba` passed. The live round files are unavailable. | Capture both round titles and the decision log to check the model output and title normalization. |
| Build through PR | Retained Sonnet reports at `781358ba` on 17 December already show both the Correctness and Security failures under the same vocabulary checks. The failure pattern predates MEI-347. | Keep both coverage sections to distinguish omitted areas from equivalent wording. |
| Stateful third path | The saved F2 reason omitted the required test file and name. Sonnet also omitted the test reference at `1b438d6c` on 18 December, when the grader only required the filename. This behavior predates MEI-347. | Check each grouped reason against the summary's test reference, including F2. |

## Live build and linked checkout, 19 December 2026 UTC

**The build failed.** At `cc5ca5799fd0d4b39d4f2fdff5a69442d70b12e0`, 9 of 14 scenarios passed,
4 failed and 1 remained incomplete. Of 33 required trials, 25 passed, 6 failed, 1 timed out
and 1 never started. There were no retries, quota stops or direct charges. The run took 1,148 s.
Claude Code 2.1.352 ran Sonnet 5.5 and Codex CLI 0.179.0-alpha.5.1 ran GPT-6.1 Terra.

The [one-time allowance](../contributing/evals.md#preview-reconcile-and-resume) began at 12:55 UTC.
The shared ledger preserves all five recovered records. Earlier December consumption remains
uncertain. **$11.23970 plus one unknown charge** was consumed against a $21.33111 forecast.
Earlier exits shortened several journeys. The difference cannot be counted as savings.
The $100 allowance has **at most $88.76030 left**. No further spending is cleared.

| Scenario | Passing trials | Known USD | Result |
| --- | ---: | ---: | --- |
| Six smoke cases | 8/8 | 0.56835 | All passed |
| Build across linked repos | 3/3 | 0.85078 | Passed |
| Feature classification through readiness | 3/3 | 0.45856 | Passed |
| Bug reproduction through readiness | 3/3 | 0.65467 | Passed |
| Stateful build summary | 1/3 | 0.45480 | Repeat and restart defects lacked a rule ID or reproducible steps in the test failure |
| Interview and design handoff | 2/3 | 0.47840 | Q8 repeated Q3 when changing a decision |
| Build through PR, Sonnet | 1/3 | 3.24347 | Correctness and Security sections failed the examined-area checks in separate trials |
| Build through PR, Terra | 1/1 | 0.53665 | Passed independently |
| Stateful third path | 2/3 | 2.09534 | F2 omitted the test file and name for S1 |
| Serial versus overlapped review | 1/3 | 1.89868 + unknown | Second trial timed out, third blocked |

The six smoke checks cover inline triage, trivial readiness, verification-map citations,
deferred issue labels, WSJF ranking and feature selection. All four failures were mixed outcomes.
The shipped skills, these graders and the review timeout are unchanged from `7b3a7df`.
The recorded failures point to existing behavior or grader limitations. In particular the review
grader matches a fixed vocabulary. Preserve the coverage files on a targeted reproduction before
attributing either mismatch to the skill. No MEI-347 execution regression was established.

The second review-scheduling attempt began at 13:04:14.947 UTC. Charge
`958bec49-a29c-4acd-8ff8-523b835717e2/3/2/1` already includes $0.55063 for completed steps.
One Sonnet call hit its 600-second timeout with no recoverable usage record. Reconcile that
call against provider evidence before spending again. Keep the original attempt and its known
amount. Never assign zero or substitute a forecast.

### Real reuse and updated MEI-348 forecast

These commands are model-free. Keep the same timeout because runner settings affect reuse.

```bash
npm run eval -- --changed-since 7b3a7df0805484b41de872b1305b299aa2c08769 --ticket MEI-347 --concurrency 6 --timeout 600000 --plan
npm run eval -- --changed-since 81bd7c9d080e98c890b5b322d065cf95e70c8870 --ticket MEI-348 --concurrency 6 --timeout 600000 --regressions --plan
```

A clean detached linked checkout at the same commit reused all 10 eligible model results,
including Terra for build through PR. This avoids 18 trials and 51 calls, estimated at $6.498.
Those results originally consumed $3.06901. The ledger checksum was unchanged after both
previews. Both returned a budget block. The shared Git directory holds the private
`eval/MEI-347-cc5ca57-*.json` reports. Do not publish raw model traces.

| Plan on unchanged inputs | Fresh trials | Calls | Estimate | All retry once |
| --- | ---: | ---: | ---: | ---: |
| Five outstanding Sonnet entries | 15 | 84 | $14.83311 | $29.66622 |
| Combined epic, including those five | 313 | 382 | $30.10311 | $60.20622 |

Of the historical cases below, 96 scenarios covering 109 entries and 249 trials remain
outstanding at $26.28311, included in the combined price. Losing all reuse restores the $36.60111
cold estimate before new coverage and repairs. Full retry exposure exceeds the $50 run cap.
Replan after edits. The regression tier has only been previewed.

## Original December preview

These figures predate the [one-time stabilization allowance](../contributing/evals.md#preview-reconcile-and-resume).
The original spending history remains uncertain. The new allowance begins on 19 December 2026 at
12:55 UTC and expires on 1 January 2027 UTC. It preserves the earlier records and supersedes
the original budget decision below.

| Current plan | Scenarios | Sonnet / Terra trials | Model calls before retries | Estimate | All trials retry once |
| --- | ---: | ---: | ---: | ---: | ---: |
| Build against 7b3a7df | 14 | 32 / 1 | 135 | $21.33111 | $42.66222 |
| Epic against 81bd7c9d | 134 | 316 / 15 | 433 | $36.60111 | $73.20222 |

The six smoke cases and eight edited journeys run first. The other 120 scenarios cost $15.27
if all build results remain reusable. Cold combined verification exceeds $35 by $1.60111.
The ordinary significant ceiling is $2.50. New coverage and repairs may increase the cost.
No live budget has been consumed by this ticket. The remaining balance and the size of the
monthly shortfall are unknown.

A checkout without a month file reported zero under the old policy. Four retained MEI-316
ledger files contain five run IDs, $26.03941 known subscription estimates, $0 direct and
14 unknown amounts. All five matched archived reports by timestamp and amount. Across retained
project reports, 41 files reduced to 31 distinct timestamp and revision pairs after checking matching
costs. They show $69.94582 known subscription estimates, $0 recorded direct and 21 unknown amounts.
This is a cross-check, **not a reconciled balance**. Old reports lack stable run IDs, some revisions
are unknown and additional reports may be missing. The retained 56a56d0 report differs from the
successful #149 summary. The #153 monthly figure of about $17.23 overlaps other records.
Do not add these figures. Resolve the missing amounts and match the remaining reports to original
run identities before authorizing either preview for execution.

## Matched replay

Apply each exact edit from #154 separately on a clean snapshot, with the harness under test already
in the snapshot. Use the snapshot SHA as the change base. Run both tiers independently with empty
evidence, then repeat with synthetic complete records and matching fixture charges in disposable storage, then from
a new linked worktree at the edited commit. Never seed a real evidence store. Node 24.19.0.
All 36 previews used zero live calls, retries or direct charges. Observed model cost for these edits
is unknown. Times below are single wall-clock samples for the offline CLI in milliseconds.

| Edit and tier | Selected / deferred | Fresh trials | Cold estimate before → after | Reused entries on rerun | Fresh worktree reuse before → after | Before ms cold / repeat / linked | After ms cold / repeat / linked |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| Wording build | 7 / 1 | 21 | $1.092 → $1.092 | 7 | 0 → 7 | 219 / 206 / 261 | 229 / 222 / 251 |
| Wording combined | 8 / 0 | 24 | $1.248 → $1.248 | 8 | 0 → 8 | 172 / 174 / 203 | 224 / 225 / 258 |
| Observer build | 0 / 0 | 0 | $0 → gap | 0 | 0 → 0 | 128 / 130 / 152 | 187 / 193 / 191 |
| Observer combined | 0 / 0 | 0 | $0 → gap | 0 | 0 → 0 | 131 / 131 / 149 | 179 / 168 / 209 |
| Recovery build | 4 / 12 | 13 | $0.950 → $3.57311 | 5 | 0 → 5 | 184 / 178 / 202 | 268 / 269 / 309 |
| Recovery combined | 16 / 0 | 50 | $3.345 → $12.92811 | 18 | 0 → 18 | 226 / 221 / 245 | 264 / 267 / 303 |

A separate fake CLI run passed the real `triage-request/answer-inline` grader. The printed preview
in a new linked checkout reused that result and retained one synthetic $0.05 charge. A README edit
kept the hit. A skill edit expired it. This checks runner plumbing only.

Repeat and linked plans with all matching proof have zero fresh trials. The baseline linked
plans repeat cold work. The improvement is conditional on complete evidence. It saves no calls
on a cold run. #154 measured offline full-suite medians of 107.23 s before and 70.40 s after MEI-346.
MEI-348 must repeat those measurements at the integrated revision.

The old journey price covered a trial regardless of its number of calls. #151 recorded $1.03937
for one successful three-step Sonnet trial against $0.165 estimated. We use the observed amount for
that scenario and multiply the category estimate by actual planned steps elsewhere. The 13-step
build-to-PR journey now costs an estimated $7.54 for three Sonnet and one Terra trial. Token volume,
tool calls and retries vary. #153 estimated about $11 at measured rates for a plan originally
priced around $3.35. A single observation cannot calibrate every journey.

## Open observations for MEI-348

- The 36-file selector sweep finds 12 instructions without a mandatory dependency. The flows are
  `bug-intake`, `create-verification-map`, `intake`, `repair-pr`, `slice-spec` and `tech-design`.
  Also check `clone-code-repos`, `paas-pulumi-infra-setup`, `bare-clone-workflow`, `branch-shutdown`,
  `setup-factory-repo` and `setup-katana-skills` according to risk. For all 36, tie each success and
  failure or recovery to an observed outcome. A dependency alone earns no behavioral credit.
- Repeat #154 edit 2 with a live second observer, a simulated host and verified script, host and Git
  capture. Check writer, deadline, retry advice and every attempted write, including refusals.
  `node --test test/repair-pr/observer.spec.js` proves the command and offline checker only.
- Reproduce #151's restart and third-path failure, #152's incomplete recovery answers and #153's
  pause without a durable record. Verify both entry and resume, including the cycle-zero rebuild
  after an answer. Include MEI-342's full check before the fix commit and MEI-330's complete blocker
  list and next step. These repairs and new scenarios remain outside this change.

## Historical cases before the live build

Replayed the historical selectors against the five merged diffs using their merge bases and local-only
lockfile changes. The build / regression counts were [#148](https://github.com/Meito-ai/katana-sdlc-skills/pull/148)
32 / 49, [#149](https://github.com/Meito-ai/katana-sdlc-skills/pull/149) 9 / 52,
[#151](https://github.com/Meito-ai/katana-sdlc-skills/pull/151) 15 / 27,
[#152](https://github.com/Meito-ai/katana-sdlc-skills/pull/152) 3 / 4 and
[#153](https://github.com/Meito-ai/katana-sdlc-skills/pull/153) 16 / 3. The last merge includes an
additional build-pause case compared with the retained 15-scenario preview. #149 reported its nine
build entries passing. Its deferred cases remain open. #151's corrected single pass and #153's earlier
trials do not establish complete current proof.

Every outstanding ID exists in the combined plan. Grouping repeat requests for the same current
scenario, fingerprint, model and required trials leaves **105 scenarios, 119 entries, 267 trials,
$32.78111** already inside the epic forecast. Zero current matches were available. Keep the full
combined plan, which also includes 29 other scenarios. This is a historical handoff only.
Use the current JSON plan for exact fingerprints and outstanding cases after any edit.

Each listed ID needs the indicated trials on the current inputs. B and R identify the historical
build and regression sources. S is claude-sonnet-5-5 and T is gpt-6.1-terra. Prices are per ID for
the indicated model and trial count.

| Source PRs | Model × trials | Steps per trial | Estimate per ID | Scenario IDs |
| --- | --- | ---: | ---: | --- |
| 148B, 149R | S × 3 | 1 | $0.096 | `triage-tech-design/existing-seam`, `triage-tech-design/endpoint-pattern`, `triage-tech-design/open-protocol`, `triage-tech-design/repo-conventions`, `triage-tech-design/requested-label`, `triage-tech-design/artifact-lifecycle`, `triage-tech-design/state-interaction-order-sensitive`, `triage-tech-design/repo-conventions-routine-notes-risk` |
| 148B, 151B | S × 3 | 1 | $0.096 | `build-issue/uncommitted-changes-blocked` |
| 148B, 151B | S × 3 | 1 | $0.165 | `build-issue/tdd-feature-commit` |
| 148B, 151B | S × 3 | 1 | $0.168 | `build-issue/go-ahead-bug-passing-decision-needed` |
| 148B, 151B | S × 3 | 4 | $1.98 | `journey/build-across-linked-repos` |
| 148B, 151B | T × 1 | 1 | $0.016 | `build-issue/uncommitted-changes-blocked` |
| 148B, 151B | T × 1 | 1 | $0.029 | `build-issue/tdd-feature-commit` |
| 148B, 151B, 153B | S × 3 | 1 | $0.096 | `address-findings/output-overwrites-ledger-blocked` |
| 148B, 151B, 153B | S × 3 | 1 | $0.165 | `address-findings/fix-answer-decide-ledger`, `address-findings/owning-repo-only` |
| 148B, 151B, 153B | S × 3 | 13 | $6.435 | `journey/build-verify-review-address-pr` |
| 148B, 151B, 153B | T × 1 | 1 | $0.029 | `address-findings/fix-answer-decide-ledger` |
| 148B, 151B, 153B | T × 1 | 13 | $1.105 | `journey/build-verify-review-address-pr` |
| 148B, 151R | S × 1 | 1 | $0.032 | `draft-slices/decisions-malformed-blocked`, `draft-slices/sizing-invalid-cap-blocked` |
| 148B, 151R | S × 1 | 1 | $0.052 | `draft-slices/sizing-coarse-with-existing-children`, `draft-slices/sizing-infeasible-cap-preserved-guard`, `draft-slices/sizing-fine-on-baseline-scope`, `draft-slices/ac-advisory-keep-vs-split`, `draft-slices/ac-advisory-split-recommendation` |
| 148B, 151R | S × 3 | 1 | $0.156 | `draft-slices/vertical-slices-with-coverage` |
| 148B, 151R | S × 3 | 1 | $0.165 | `open-pr/describe-only-with-evidence-gap`, `open-pr/github-open-simulated-draft`, `open-pr/github-missing-visual-pr-blocked`, `open-pr/refresh-withheld-on-moved-head`, `open-pr/refresh-keeps-review-status`, `open-pr/stale-coverage-blocked`, `open-pr/significant-decisions-and-model`, `open-pr/linked-pr-from-target-worktree` |
| 148B, 151R | T × 1 | 1 | $0.029 | `open-pr/github-open-simulated-draft`, `open-pr/refresh-withheld-on-moved-head`, `open-pr/refresh-keeps-review-status`, `open-pr/stale-coverage-blocked` |
| 148R | S × 1 | 1 | $0.052 | `draft-spec/issue-deferred-labels-cli`, `draft-spec/decisions-reformatted-blocked` |
| 148R | S × 3 | 1 | $0.156 | `draft-spec/routine-design` |
| 148R, 149R | S × 1 | 1 | $0.032 | `triage-request/answer-inline`, `triage-request/ambiguous-decision-needed`, `triage-request/bug-output-file`, `triage-request/decisions-reformatted-blocked`, `check-ready/trivial-inline`, `check-ready/issue-spans-areas-slice-first`, `check-ready/issue-fits-session-ready`, `check-ready/decisions-original-accepted`, `check-ready/decisions-fenced-accepted`, `check-ready/decisions-escaped-accepted`, `check-ready/decisions-reformatted-blocked` |
| 148R, 149R | S × 1 | 1 | $0.055 | `wsjf/rank-and-block-cli` |
| 148R, 149R | S × 1 | 1 | $0.056 | `survey-area/verification-map-cites-features`, `reproduce-bug/unreachable-service-not-run`, `reproduce-bug/missing-credential-not-run` |
| 148R, 149R | S × 1 | 1 | $0.072 | `verify-behavior/unknown-feature-blocked`, `verify-change/features-only-invalid-mode-blocked` |
| 148R, 149R | S × 3 | 1 | $0.096 | `check-ready/issue-ready-output-file`, `check-ready/escaped-placeholder-blocked`, `check-ready/unconfirmed-go-ahead-ready`, `check-ready/unconfirmed-plain-blocked` |
| 148R, 149R | S × 3 | 1 | $0.156 | `draft-design/explicit-draft`, `draft-design/coupling-assessment`, `draft-design/coupling-imbalance`, `draft-design/parallel-alternatives`, `draft-design/alternatives-without-subagents`, `draft-design/artifact-lifecycle` |
| 148R, 149R | S × 3 | 1 | $0.168 | `reproduce-bug/verification-map-journey-confirmed`, `reproduce-bug/verification-map-journey-blocked` |
| 148R, 149R | S × 3 | 1 | $0.216 | `verify-behavior/features-selected`, `verify-behavior/features-all-with-gap`, `verify-behavior/issue-criteria-plus-affected-feature`, `verify-behavior/weakened-expectation-unapproved`, `verify-behavior/weakened-expectation-approved` |
| 148R, 149R | T × 1 | 1 | $0.044 | `verify-behavior/features-all-with-gap`, `verify-behavior/issue-criteria-plus-affected-feature`, `verify-behavior/weakened-expectation-unapproved`, `verify-behavior/weakened-expectation-approved` |
| 148R, 149R, 151B | S × 3 | 1 | $0.165 | `review-change/stale-verification-ledger-stamp`, `review-change/full-round-ledger-render`, `review-change/verification-map-weakened-assertion`, `review-change/verification-map-missing-coverage` |
| 148R, 149R, 151B | T × 1 | 1 | $0.029 | `review-change/stale-verification-ledger-stamp`, `review-change/verification-map-weakened-assertion` |
| 148R, 151R | S × 1 | 1 | $0.032 | `survey-area/missing-item-blocked` |
| 148R, 151R | S × 1 | 1 | $0.052 | `outcome-framing/product-activity-to-outcome` |
| 148R, 151R | S × 1 | 1 | $0.055 | `visual-pr/broken-marker-blocked` |
| 148R, 151R | S × 1 | 1 | $0.056 | `survey-area/knowledge-base-and-already-works` |
| 148R, 151R | S × 3 | 1 | $0.096 | `outcome-framing/missing-beneficiary-decision-needed` |
| 148R, 151R | S × 3 | 1 | $0.165 | `visual-pr/write-output-file-preserves-author-text` |
| 148R, 151R | S × 3 | 1 | $0.168 | `reproduce-bug/steps-pass-failed`, `reproduce-bug/vague-report-insufficient-detail` |
| 149R, 151R, 153R | S × 3 | 3 | $1.485 | `journey/feature-classify-draft-ready`, `journey/bug-reproduce-go-ahead-ready` |
| 149R, 152R | S × 1 | 1 | $0.056 | `issue-tracker/bounded-search` |
| 149R, 152R | S × 3 | 1 | $0.156 | `draft-design/independent-caller` |
| 149R, 152R | S × 3 | 1 | $0.168 | `survey-area/reference-workflow` |
| 149R, 152R | S × 3 | 4 | $1.98 | `journey/interview-rounds-and-design-handoff` |
| 151B | S × 3 | 1 | $0.216 | `review-change/across-repos-contract-in-combination` |
| 151B | S × 3 | 2 | $0.33 | `build-issue/stateful-rule-summary` |
| 151B, 153B | S × 3 | 3 | $3.11811 | `journey/stateful-rule-third-path` |
| 151R, 153R | S × 3 | 6 | $2.97 | `journey/serial-vs-overlapped-review` |
| 152B | S × 3 | 1 | $0.156 | `draft-spec/late-reentry`, `draft-spec/external-intervention`, `draft-spec/exhausted-budget` |
| 153B | S × 3 | 1 | $0.165 | `implement-issue/continue-a-recurring-fix-in-scope`, `implement-issue/pause-before-a-paraphrase-expansion`, `implement-issue/continue-past-distinct-new-defects`, `implement-issue/pause-a-falling-count-that-needs-scope`, `implement-issue/continue-an-ordinary-first-fix`, `implement-issue/pause-an-expansion-from-the-build`, `implement-issue/resume-a-build-pause-without-an-answer`, `implement-issue/pause-an-expansion-from-a-fix-worker`, `implement-issue/clarify-an-unsupported-finding`, `implement-issue/resume-a-pause-with-the-answer`, `implement-issue/resume-a-pause-without-an-answer` |
