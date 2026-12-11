# An epic without a PRD

Read this when step 1 finds no PRD for the epic.

Pass `draft-slices` no `prd`: it then drafts a requirement list from the card, used only to
check coverage in this run. Tell the user the list was drafted. The tickets carry no `Spec:` line and no
`Covers:`: step 5 passes no `parent-prd`, and its `links` holds only `Epic: <epic link>`.
