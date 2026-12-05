---
"katana-sdlc-skills": patch
---

katana is now an apm marketplace, so you install it without editing `apm.yml`:

- Register it once with `apm marketplace add Meito-ai/katana-sdlc-skills --name katana`, then install any skill by name: `apm install setup-katana-skills@katana`. `apm marketplace browse katana` lists them all, each with its description.
- Without the marketplace, one line does the same: `apm install "Meito-ai/katana-sdlc-skills/src/skills/<path>#<tag>"`.

Every install pins an exact release tag. Existing `apm.yml` entries keep working; you need to change nothing. To upgrade, run `apm marketplace update katana` and `apm install setup-katana-skills@katana`, then rerun `/setup-katana-skills`.
