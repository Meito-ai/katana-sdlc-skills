# State rules

Read when a change's operations depend on earlier operations, or when a `state-rules` summary is passed.

## When a rule is needed

A **state rule** is a property that must hold after every operation in a sequence. A change needs one
when an operation it adds or alters reads state another operation writes, and correctness depends on
their order, repetition, interruption or recovery: a status or lifecycle field, retries or resume, a
cache or derived view, a queue or event handler, a multi-step form, a migration over live data. A pure
function, a single read, or a create, update or delete that no rule spans needs none: write
`none: <why no operation depends on prior state>` and keep ordinary tests.

Trace each rule to an approved source: a criterion (`AC2`), requirement (`R4`), confirmed finding
(`F3`), `design:`, `adr:`, `domain:` or `contract:` with its reference. Invent none.

## Sequence tests

Put each rule's test in the project's normal suite; a rule whose only seam is an end-to-end scenario
outside the `checks` commands marks `Run: e2e` and names its scenario. Across repos (`repo` passed)
every rule's test sits in that repo's own suite: the check rejects `Run: e2e` there. Test first: the
test fails before the behaviour exists.

- Check the rule after every applicable step, not only at the end.
- Cover the relevant invalid, repeated, interrupted and interacting operations and the recovery path
  (a restart, reload, retry or resume that rebuilds state from storage).
- Use bounded property-based tests only where the project already has a library for them; otherwise
  fixed, repeatable sequences.
- A failure message names the rule ID, the starting state, the exact steps and any seed, so
  replaying them on the same revision reproduces it.

## Summary format

The report holds one `## State rules` section, before `## Checks`, under a header `Commit:` line:

```
## State rules

### S1 · Every unresolved problem on an order stays visible
- Source: AC2
- Operations: pay (open → paid); failPayment (paid → payment-failed, adds a problem); restart (stored → reloaded)
- Shared state: `problems` written by failPayment and rejectRefund, read by visibleProblems, save and restore
- Failure and recovery: a repeated failPayment keeps one problem; restore rebuilds every stored problem
- Sequences: pay → failPayment; pay → rejectRefund; pay → failPayment → restart; failPayment twice
- Paths: `src/orders.js`
- Test: `test/orders.test.js` › `S1 keeps every unresolved problem visible`
- Result: pass
```

`Test` names a file and the test as written in that file: a function name, a `describe`/`it` label or a
table entry's name. Add `- Run: e2e` when the test is such a scenario. `Result` is `pass`, or
`fail` with `- Replay: <command, steps and seed>`. Number rules `S1`, `S2`, … and keep IDs stable.

When a fix changes a rule's behaviour, sequences or test, update that entry, keep the rest, and stamp
the new `Commit:`. Check the summary before handing it on:

```bash
node <skill-dir>/scripts/state-rules.mjs check <summary> --commit <sha> [--checks <report>] [--checkout <dir>] [--repo <name>]
```

It fails on a missing section or field, a malformed rule heading or other line outside this format,
a repeated field, a duplicate ID, an unknown source, a
test or path absent at the commit, any `fail` result (naming its `Replay`, which a `fail` needs), a
stale rule (its `Paths` or test changed since the summary's commit) and an `e2e` rule whose scenario
has a `fail` row in the `--checks` report at that commit. An `evidence` row naming the scenario
passes it. A `gap` row naming the scenario, or recorded for one of its source criteria (a budget block), passes and stays in the report; no row, as with `Evidence: off`, is invalid:
the build's E2E run must execute the scenario, or its sequence test moves into the suite. Without
`--checks`, as in build and fix runs, the row is left to the handoff. With `--repo`, any `e2e` rule fails.
