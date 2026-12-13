# Updating the verification pack

Step 4 runs this when `verification-map` was passed. [pack-contract.md](pack-contract.md) gives the
pack's layout, the runbook sections and the feature file shape. `<skill-dir>` is this skill's
directory. The build keeps the pack in step with the code; it does not drive the product, which is the
independent verifier's job.

1. Run `node <skill-dir>/scripts/check-pack-index.mjs <verification-map>` and keep the findings it
   prints as the starting point. Read the pack's `README.md` and every feature file. A feature is
   **touched** when the diff changes one of its entry points, source paths or shared dependencies.
2. **Touched features.** Update each touched feature file so its entry points, source paths,
   preconditions and cases describe the built behaviour. Keep every case ID and assertion the change
   does not alter. Change or remove an assertion only where the issue's criteria, the approved design
   or `decisions` change that behaviour, and then to the approved behaviour, never to whatever the
   code now does. Add a case for each user-visible criterion the change brings to a touched feature.
3. **New features.** For each user-facing feature the change introduces that no indexed feature
   covers (a new route, command, endpoint, exported API or screen), add `features/<feature-id>.md`
   under a new stable kebab-case ID, and its row in the `## Feature Index`. Its cases drive the
   issue's user-visible criteria. When it runs on a surface the runbook lacks, add that
   `### Surface:` section from what the repo shows, and list each prerequisite the repo does not show
   (a credential source, an external service) under the feature's `## Known obstacles`.
4. Leave untouched features and the pack's `scripts/` alone. A change with no user-facing effect
   touches no feature and leaves the pack unchanged.
5. Run the index checker again and fix every finding the edits caused, until it prints no finding
   beyond the starting ones. Report each starting finding under **Docs** as `pre-existing: <finding>`.
6. If any pack file changed, stage each by name and make one commit of the pack alone, before step 5's
   final checks: `docs: update verification map for <the change>`. In its body, name the criterion or
   decision behind each changed or removed assertion, one `Approved-by: <criterion or decision>` line
   per case.

List each pack file added or updated, with what changed and that commit, under **Docs**.
