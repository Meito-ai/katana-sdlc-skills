# Tech

For primary or secondary tech epics:

- **Smells**: change verbs are fine; flag vague verbs only without object or characteristic (`refactor ·
  clean up · rework · improve · optimize · modernize · tech debt · upgrade`).
- **Title**: `<change> to <improve a characteristic or DORA metric>`
- **Success measures**: either a repeatable **fitness function** (baseline → target, e.g. `p99 < 300ms at
  2k rps`, `zero import cycles`), or a **DORA metric** + service/team + direction (target optional). Pick
  from below (or name another characteristic + measure).

## Architectural characteristics

| Characteristic | Typical measure |
|---|---|
| Availability | Uptime SLO / month, error-budget burn |
| Reliability / fault tolerance | Error rate; survives node/zone loss |
| Recoverability | RTO and RPO (restore drill) |
| Performance | p95 / p99 latency, throughput |
| Scalability | Load holding latency SLO |
| Elasticity | Scale-out time under burst |
| Security | Open critical vulnerabilities, time to patch |
| Deployability | Independent deploy; pipeline duration |
| Testability | Fast-suite duration; fast-test coverage share |
| Maintainability | Dependency-rule violations (cycles/layers), coupling |
| Observability | Incidents alerted before user report |
| Cost efficiency | Cost per request, tenant, or environment |

## DORA metrics

For software-delivery changes (pipelines, testing, release):

| Group | Metric | Better |
|---|---|---|
| Throughput | Change lead time (commit -> production) | shorter |
| Throughput | Deployment frequency | more often |
| Throughput | Failed deployment recovery time | shorter |
| Instability | Change fail rate | lower |
| Instability | Deployment rework rate | lower |
