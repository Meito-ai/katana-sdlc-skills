# MEI-347 verification handoff

The [two preview commands](../contributing/evals.md#preview-reconcile-and-resume) use the original
[MEI-346 baseline and patches](https://github.com/Meito-ai/katana-sdlc-skills/pull/154).
Run them again on the integrated changes. No live trials were authorized against the unresolved
balance. This comparison uses offline checks, model-free plans and disposable synthetic cache records.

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

## Outstanding cases by current input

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
