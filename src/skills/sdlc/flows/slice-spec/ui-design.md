# An epic that needs a UI design

Read this at step 5 while the epic is labelled `needs-ui-design`: its UI design is not yet attached, so the
tickets that touch the UI wait for it. Slicing itself is never held back.

1. When the decisions file has no `Does this need a UI design?` line, append
   `Does this need a UI design? -> needed (the epic is labelled needs-ui-design)`. A line a caller's folder
   already holds stands.
2. `draft-issue` reads that line with each ticket's breakdown entry, and its label plan adds
   `needs-ui-design` to a ticket whose entry reads `UI: yes`. A `UI: no` ticket does not get it.
3. Step 7 publishes a `needs-ui-design` ticket with that label beside its readiness label
   (`ready-for-agent`, or `needs-info`), and the report lists these tickets: the build waits for the
   designer, who attaches the design and removes the label.
