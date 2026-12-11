# Type hints

Where value sits in Step 4 by item type:

- **Product**: mostly **BV** (from KPI).
- **Tech**: BV is usually low; score in **RR/OE** (lower change-fail/recovery time = RR; better
  deployability/testability = OE) so tech work ranks fairly without user-facing BV.
- **Compliance**: avoided penalty/exposure = **RR**; deadline = **TC** (fixed-date profile).

## Bug

Read `Severity:` (Critical/High/Medium/Low) and reach from the description. If missing, score as a regular
issue from reach and add a `missing-severity` problem.

| Severity | RR/OE |
|---|---|
| **Critical** | 13–20 |
| **High** | 8–13 |
| **Medium** | 3–5 |
| **Low** | 1–2 |

- **RR/OE**: severity (risk removed).
- **BV**: reach/frequency (BV bands).
- **TC**: active user-hit bug >= 3–8 (peak affected); SLA/contract -> fixed-date; latent/unhit -> 1–3.
