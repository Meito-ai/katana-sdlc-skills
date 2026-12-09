# A decision not to do the work

Read this when, in step 4's grilling, the user decides the work will not be done: they reject the idea, or
settle that it is already covered or out of the product's scope. Only the user's own words decide it,
never a `(provisional)` answer and never a recommendation: nobody else may reject work.

1. **Record it.** Append `Will this work be done? -> no (<who answered>)` to the decisions file, with the
   user's reason as they gave it.
2. **Say why.** For a tracker item, post the reason as a comment (**Comment**): the user's reason, the
   date, and `Closed as wontfix`.
3. **Close it.** Label the item `wontfix`, under the name `label-map` gives it (**Labels**, **Update an item**;
   creating a label the tracker lacks is the user's decision just taken), and close it in the tracker's closed state. A move to the
   state the `States:` line maps `wontfix` to is a later step's work: until then, label and close.
4. **Stop.** No draft, no preview and no `slice-spec`. Report the comment's link, and remove the run
   folder. Free text has no item: report the decision and the reason.
