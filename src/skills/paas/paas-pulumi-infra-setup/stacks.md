# Creating the stacks

Read in step 7 of `SKILL.md`, before offering to create the stacks.

Offer it only when the backend is reachable (Pulumi Cloud: `PULUMI_ACCESS_TOKEN` set or
`pulumi whoami` succeeds; a bucket: `pulumi login '<url>'` works) and the provider's credentials and
`SSH_PUBLIC_KEY` are set in the environment. With the user's yes, from `<infra-dir>` (the directory step 2's layout question chose): `pulumi stack init` for each
stack (`<org>/<project>/<stack>` on Pulumi Cloud), then `pulumi preview --stack <first stack>`.
Report the preview's plan. A failed preview is a finding to fix in step 5's code, not a reason to
skip.
