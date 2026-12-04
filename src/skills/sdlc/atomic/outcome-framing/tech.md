# Tech

Read when the epic's type is tech, as its primary type or as a mixed epic's secondary one. Each section
below is the step of `SKILL.md` it names.

## 3. Smells

Change verbs are allowed, since engineers need to see the change. Flag a vague verb only when the title
names neither an object nor a characteristic:
`refactor · clean up · rework · improve · optimize · modernize · tech debt · upgrade`.
"Refactor billing" is a smell; "Split billing module so payment changes deploy independently" is not.

## 4. Title

`<change> to <improve a characteristic or DORA metric>`

## 5. Success measures

Either:

- a **fitness function** with baseline → target, an automated or repeatable check the epic itself can
  pass (`p99 checkout latency < 300ms under 2k rps`, `zero import cycles between modules`); or
- a **DORA metric** + the service or team it is measured on + the direction (`change lead time for
  orders-service: down`). DORA moves over weeks across many changes, so a target is optional.

Pick from the [characteristics](#architectural-characteristics) and the [DORA metrics](#dora-metrics).

## Architectural characteristics

From Richards & Ford, _Fundamentals of Software Architecture_. Each needs a fitness function or a
metric; the right-hand column shows the shape.

| Characteristic | Typical measure |
|---|---|
| Availability | uptime SLO per month, error-budget burn |
| Reliability / fault tolerance | error rate; survives loss of a node or zone |
| Recoverability | RTO and RPO, proven by a restore drill |
| Performance | p95 / p99 latency, throughput |
| Scalability | load at which the latency SLO still holds |
| Elasticity | time to scale out under a burst |
| Security | open critical vulnerabilities, time to patch |
| Deployability | service deploys independently; pipeline duration |
| Testability | fast-suite duration; share of changes covered by fast tests |
| Maintainability | dependency-rule violations (cycles, layer breaches), coupling |
| Observability | incidents detected by alerting before users report them |
| Cost efficiency | cost per request, tenant or environment |

A characteristic outside the list is fine: name it and its measure.

## DORA metrics

Five software-delivery metrics ([dora.dev](https://dora.dev/guides/dora-metrics/)), measured per
service or team. Fit them to epics that change how software is delivered (pipelines, testing, release
process); runtime and structural work fits the characteristics better.

| Group | Metric | Better is |
|---|---|---|
| Throughput | Change lead time: commit to production | shorter |
| Throughput | Deployment frequency | more often |
| Throughput | Failed deployment recovery time | shorter |
| Instability | Change fail rate: deployments needing immediate intervention | lower |
| Instability | Deployment rework rate: unplanned deployments caused by production incidents | lower |
