# Type hints

Read in step 4, for the item's type: product, tech or compliance, or a bug fix.

Where the value of each kind of epic or issue tends to sit:

- **Product**: BV carries most of it; take it from the item's KPI.
- **Tech**: BV is usually low; the value is **RR/OE**. A lower change fail rate or failed deployment
  recovery time is risk reduction; better deployability or testability is opportunity enablement.
  Score it there, so tech epics and tech issues do not lose the ranking for having no user-facing value.
- **Compliance**: the penalty or exposure avoided is **RR**; **TC** is the fixed-date profile, from
  the deadline.

## Bug

A bug fix is scored from the `Severity:` line in its description: a level, Critical, High, Medium or
Low, set from the reproduction, with the bug's reach. Without the line, score the item as an issue from
its reach and list the missing line among the problems.

| Severity | RR/OE |
|---|---|
| **Critical** | 13–20 |
| **High** | 8–13 |
| **Medium** | 3–5 |
| **Low** | 1–2 |

- **RR/OE** carries the severity: the broken behaviour is the risk the fix removes.
- **BV** is the reach: who hits the bug and how often, in the BV bands.
- **TC**: a bug users hit today loses value every day it waits, so at least 3–8 (peak affected by
  delay). A fix due by an SLA or a contract takes the fixed-date profile. A latent bug nobody hits yet
  scores 1–3.
