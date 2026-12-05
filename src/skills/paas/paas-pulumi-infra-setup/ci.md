# CI workflow

Read in step 6 of `SKILL.md`, when the user chose the CI workflow.

Fill [templates/infra-workflow.yml](templates/infra-workflow.yml) into
`.github/workflows/infra.yml`, and write `integration/preview.spec.ts` and its `test:integ` script
from the reference design.

Done when no `%%` placeholder and no `[if` marker is left, and the unit tests are still green.
