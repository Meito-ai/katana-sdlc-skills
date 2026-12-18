---
"katana-sdlc-skills": patch
---

`draft-spec` now writes self-contained issue descriptions so engineers can understand what goes wrong today, who is affected, and when and how the workflow changes without opening the parent spec or prior conversation:

- Opens `## What to build` with the plain-language problem and intended outcome before technical details, keeping the existing issue headings and machine-readable fields unchanged.
- Names each affected stage, who acts there, and what changes compared with today for multi-stage work, and distinguishes existing interfaces from proposed additions or changes when `## Key interfaces` is settled.
- Explains trigger, rationale, recipient choices, and non-blocking status for warnings, and shows a concrete step-by-step sequence with observed and expected results when event order, retries, or restarts matter, while keeping simple standalone issues concise with no invented stages, warnings, or requirements.
- Marks every `## Key interfaces` and `## Testing seams` line of an agent-drafted design `(agent-chosen; prior art: …)`; a seam's own `prior art:` field no longer stands in for the marker.
