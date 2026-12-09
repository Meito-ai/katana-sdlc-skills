---
"katana-sdlc-skills": patch
---

`bug-intake`, `build-up-spec` and `slice-spec` now move each item they label to the board column the `States:` line maps its state to, so the board shows what each item waits for:

- The label is always set; the move happens only for a state the `States:` line maps. A state it leaves out stays a label only, and nothing reports it.
- An item with several katana labels moves to the first mapped state in the order `wontfix`, `needs-info`, `needs-tech-design`, `needs-ui-design`, `needs-spec`, `ready`.
- A state mapped to a tracker state the tracker lacks leaves the item where it is, and the report names the item and its state.
- An item closed as `wontfix` moves to the `wontfix` column when one is mapped, and is closed in the tracker's closed state otherwise.
- An epic moves only to a design state from `build-up-spec`, and to `ready` once `slice-spec` has published its tickets.
- `setup-katana-skills` asks, for each katana state, whether it gets a column or stays a label, and asks for a `ready` column whenever a waiting state gets one. Re-run it to choose your columns.
