# Worked examples

Numbers come strictly from input; unknowns become placeholders.

## Product

**Before:** `Daily Budget Threshold Implementation` (no description)

```
### Daily Budget Threshold Implementation
Type:     product - planners notice; no external mandate
Smells:   Implementation
Title:    Media planners will be able to set daily spend caps per flight, resulting in fewer budget overruns.
Description:
## Goal
Planners cap daily spend per flight themselves without ops intervention.
## Scope
[add scope]
## Success measures / DoD
- Flights exceeding daily budget: [add baseline] -> [add target]
Changed:  Output -> Outcome: names implementation, not capability; added Goal and Success measures
Open:     [add baseline], [add target], [add scope]
```

## Tech (with Out of scope)

**Before:** `Refactor deploy pipeline` — "Every merge rebuilds all 14 services (~50 min). Split into
per-service pipelines with path filters. Shared libs still trigger all."

```
### Refactor deploy pipeline
Type:     tech - isolated deploys for team; no user/external trigger
Smells:   Refactor (no object/characteristic)
Title:    Split monolithic deploy into per-service pipelines to cut change lead time
Description:
## Goal
A single-service change ships without rebuilding the other 13 services.
## Scope
Per-service pipelines with path filters.
## Out of scope
Shared-library changes (still trigger all services).
## Success measures / DoD
- Fitness function: single-service change rebuilds 0 other services (today: 13)
- Single-service pipeline duration: ~50 min -> [add target]
- DORA change lead time, all services: down
Changed:  Activity -> Impact: names work, not gain; moved shared-lib caveat to Out of scope
Open:     [add target]
```

## Compliance

**Before:** `GDPR - implement data deletion` — "Audit finding F-12: manual erasure takes 60+ days; Art. 17 +
DPA commit to 30 days. Due 2027-03-31."

```
### GDPR - implement data deletion
Type:     compliance - audit finding + DPA commitment
Smells:   implement (no obligation in title)
Title:    Meet the 30-day GDPR erasure commitment (finding F-12) by 2027-03-31
Description:
## Goal
Every erasure completes within 30 days, closing F-12.
## Scope
Automated erasure replacing manual handling.
## Success measures / DoD
- Obligation: GDPR Art. 17; DPA 30-day clause; finding F-12
- Deadline: 2027-03-31
- Evidence: erasure log showing <=30d completion, sampled by auditor
Changed:  Output -> Impact: names mechanism, not obligation
Open:     none
```

## Mixed (product primary, tech secondary)

**Before:** `Rebuild checkout on new platform` — "Checkout p95 is 3.1s; new platform gives payments team
independent deploys."

```
### Rebuild checkout on new platform
Type:     product - shoppers feel latency; independent deploys secondary (no split: one move)
Smells:   Rebuild
Title:    Shoppers will be able to check out without waiting, resulting in lower p95 latency than 3.1s.
Description:
## Goal
Shoppers complete checkout without latency abandonment.
## Scope
Move checkout to new platform with independent deploys.
## Success measures / DoD
- Checkout p95 latency: 3.1s -> [add target]
- Secondary (tech): DORA deployment frequency for payments team: up
Changed:  Output -> Outcome; kept tech measure as secondary
Open:     [add target]
```

## Skipped (time-boxed container / issue)

- `FY27Q1 Platform work` -> `Changed: skipped - Activity, time-boxed container. Which outcomes does this
  quarter serve? Each is its own epic.` (original untouched).
- `Add retry to payment webhook handler` -> `Changed: skipped - Activity, task-sized issue. Does this belong
  in an epic, and which one?` (original untouched).

## Decision needed

Unsettled node (`Cut checkout latency`, 3.1s p95, cart service move):

```
Options: product | tech
Recommendation: product - shoppers wait through a 3.1s p95
decision needed: Would shoppers notice the change in checkout latency?
```

No beneficiary (`Platform hygiene` — "Misc cleanups"):

```
Options: product | tech | compliance
Recommendation: tech - cleanups no user or regulation asks for
decision needed: What does this epic unlock, and for whom?
```
