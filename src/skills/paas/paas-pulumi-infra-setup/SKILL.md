---
name: paas-pulumi-infra-setup
description: "Interview the user, then scaffold a home-grown PaaS's infrastructure layer with Pulumi in TypeScript: server groups, private network, firewalls and static IPs on one of ten clouds, with stacks, tests and a runbook. Never deploys."
disable-model-invocation: true
---

# PaaS Pulumi infra setup

Scaffold the **infra layer** of a home-grown PaaS: the servers, their private network, firewalls and
static IPs, as a small Pulumi TypeScript program meant to be changed later. Everything above the
servers (databases, storage, reverse proxies, DNS) belongs to later layers and stays out.

**A person deploys.** The skill writes files and runs local checks, but runs no `pulumi up`, `destroy`
or `refresh`, and commits nothing: the user reviews and commits the result.

## Requirements

- **Upstream skills**: `pulumi-overview`, `pulumi-best-practices` and `pulumi-component` from
  `pulumi/agent-skills` **>= v2.0.0**. This skill's `apm.yml` declares them, but a repo that already
  pins `pulumi/agent-skills` keeps its own pin and subset, silently, so step 1 checks they are
  deployed.
- **A Node.js repo** managed with apm.
- **Pulumi CLI** only for Hostinger (its SDK is generated) and for the optional `stack init` /
  `preview` in step 7.
- **Web access**, to retrieve what the cards leave out ([catalog.md](catalog.md)), plus the provider's credentials or
  CLI where the card's catalog needs them.
- **Pulumi MCP server**, optional: when connected, its registry tools are the quickest schema lookup.

`<skill-dir>` below is the directory holding this `SKILL.md`. Its files:

- [reference-design.md](reference-design.md): the provider-neutral program every run writes.
- [catalog.md](catalog.md): where and how to retrieve what a card leaves out, the live catalog included.
- `providers/<provider>.md`, the **card**: what rarely changes about one provider (its Registry
  package, credential method, building blocks by the vendor's product names, and quirks) and where
  its **live catalog** is. The card fills every `card:` slot of the reference design; the catalog fills
  every `catalog:` slot.

## 1. Detect

```bash
node '<skill-dir>/scripts/detect.mjs'
```

Stop, and say why, when:

- `language` is not `node`: "v1 supports Node.js repos; Pulumi for `<language>` is planned."
- `pulumi.projects` is not empty: name each `Pulumi.yaml`. This skill creates new setups only;
  changing an existing one is `pulumi-best-practices` and `provider-upgrade` territory.
- `apm.manifest` is false: this skill installs its companions with apm.

Note what the report settles, so the interview skips it: package manager, monorepo layout, test
runners, task names, GitHub origin, Pulumi CLI and login, an existing Pulumi MCP entry.
Note which of the three required skills `apm.pulumiSkills` lacks: step 4 adds them.

## 2. Interview

One question at a time, in this order. Lead with the recommended answer, and skip a question the report
already settled. Record each answer: step 3 shows them all.

1. **Provider.** No recommendation; the user picks one, each with its card at
   `providers/<card>.md`: AWS (`aws`), Microsoft Azure (`azure`), Google Cloud (`gcp`), Alibaba Cloud
   (`alibaba`), DigitalOcean (`digitalocean`), Hetzner Cloud (`hetzner`), Linode / Akamai Cloud
   (`linode`), OVHcloud (`ovhcloud`), UpCloud (`upcloud`), Hostinger (`hostinger`, a Terraform provider
   through Pulumi's bridge).

   Then read the card in full, and retrieve its package and credential variables as
   [catalog.md](catalog.md) says: every later question draws on them. Asked for Equinix or
   Cloudflare: neither fits a server-group setup (Equinix Metal was retired; Cloudflare runs no
   servers). Hostinger with no Pulumi CLI (`pulumi.cli.version` is null): install the CLI first, or
   pick another provider.
2. **Layout.** In a monorepo: a **dedicated workspace package** (recommended) at `packages/infra`
   (`libs/infra` when the workspace globs use `libs/*`), or a **folder inside an existing project**:
   ask which, and propose `<project>/infra`. In a single-package repo, `infra/`, without asking. Also
   state the Pulumi project name, the report's `repoName` lowercased, and let the user change either.
3. **Stacks.** Recommend `staging` and `prod`; accept any list. The first stack is the one CI
   deploys on merge.
4. **State backend.** Recommend **Pulumi Cloud**, and ask the organization (propose
   `pulumi.cli.user` when logged in). Alternative: a self-managed bucket URL (`s3://`, `gs://`,
   `azblob://`); warn that the Pulumi MCP server and this skill's CI workflow need Pulumi Cloud.
   Local files only for a quick try-out.
5. **Region and image.** Look up the live catalog first ([catalog.md](catalog.md)). Propose a region
   near the user, the same for every stack unless they want otherwise, and the newest Ubuntu LTS image
   the region offers. Then the card's extra config keys.
6. **Servers.** Resolve the size tiers against the region's catalog (reference design, "Size
   tiers") and show each pick with its spec and monthly price. Then ask for the server groups: a
   name (`app`, `worker`, `db`, ...), whether it is an **ingress** group (static IP, public 80/443),
   and per stack a count and a size (a tier, or an exact type from the catalog). Recommend one
   ingress group `app`, 1 x S in every stack.
7. **First boot.** `none` or `docker`; recommend `docker`.
8. **CI workflow.** Offer only when `git.github` and the backend is Pulumi Cloud, and recommend it.
   Otherwise say which condition failed.
9. **Pulumi MCP server.** Offer only with Pulumi Cloud and no entry yet (`apm.pulumiMcp` is false);
   recommend it.
10. **Extra Pulumi skills**, any of: `pulumi-esc` (secrets and config as environments),
    `pulumi-automation-api` (programs that drive Pulumi), `provider-upgrade` (safe provider bumps).
    Default none; skip the ones already deployed.

## 3. Confirm the plan

Show, and let the user edit before anything is written:

- the files to create, as a tree, and every existing file to edit with the change: the infra or host
  `package.json`, the host's build and test config (folder mode: exclude `<infra-dir>`), `turbo.json`
  / `nx.json` only when they list per-package entries, `apm.yml`, the agent file, `.gitignore`;
- each `Pulumi.<stack>.yaml` in full, with the catalog source and date behind its region, image and
  sizes;
- the dependencies to add, with versions (`npm view <package> version`);
- the credentials the user will need (the card's method, the variable names retrieved for it), and
  where each comes from;
- the card's billing warning, when it has one (Hostinger).

Done when the user approves the plan. Write only what it lists.

## 4. Install

1. **apm.** Add the chosen extras and any missing required skill as **one** entry under
   `dependencies.apm`, listing the three required skills too: apm keeps one subset per repository and
   silently drops the rest. When the repo
   already has an entry for `pulumi/agent-skills`, extend its `skills:` list instead; if its `ref` is
   older than v2.0.0, say so.

   ```yaml
   - git: pulumi/agent-skills
     ref: "^2.0.0"
     skills:
       - pulumi/pulumi-overview
       - pulumi/pulumi-best-practices
       - pulumi/pulumi-component
       - pulumi/<each extra>
   ```

   With the MCP server chosen, copy [templates/mcp-entry.yml](templates/mcp-entry.yml) under
   `dependencies.mcp`, comment included. Run `apm install`.
2. **Packages.** Add `@pulumi/pulumi`, the provider's npm package and `tsx` (Pulumi runs the
   program through it), plus the test runner's packages only when the repo lacks them. Package
   mode: the infra `package.json`. Folder mode: the host's `devDependencies`. Run the repo's install
   command.
3. **Bridged provider** (Hostinger): generate its SDK in `<infra-dir>` as the card says, and add
   `sdks/` to `<infra-dir>/.gitignore`.

Done when every chosen skill is deployed under `.claude/skills/` or `.agents/skills/`, and the card's
package resolves from `<infra-dir>`.

## 5. Write the program

Load `pulumi-best-practices` and `pulumi-component` first: the program follows them. Then write
every file of the reference design's layout, filling each `card:` slot from the card.

Check every resource's arguments and outputs against the installed type definitions
(`node_modules/<package>/<resource>.d.ts`, or `sdks/` for a bridged provider) or the MCP registry
tools, never from memory: the card names the vendor's products, not the resources or their fields.
Where a product maps to several resources, or one resource has a
deprecated successor, follow the package documentation's current recommendation. Where the card
says **verify**, check before relying on it, and report what you found.

Then run the typecheck and the unit tests, and fix the code until both are **green**. A test that
encodes a wrong assumption about the provider is fixed, and the change named in the report; a test
is never deleted or skipped to get green.

Done when the typecheck passes and every test the reference design lists exists and passes.

## 6. Write the CI workflow

Only when the user chose it: follow [ci.md](ci.md).

## 7. Create the stacks (optional)

Offer it only when the backend and the provider are reachable, as [stacks.md](stacks.md) says.

## 8. Runbook and agent wiring

1. **Runbook.** Fill [templates/runbook.md](templates/runbook.md) into `docs/runbooks/infra.md` when
   the repo has `docs/runbooks/`, else `<infra-dir>/README.md`. Every command in it must run as
   written, in Bash, Zsh and PowerShell 7. Done when no `%%` placeholder and no `[if` marker is left.
2. **Agent files.** Pick them as `setup-katana-skills` does: `AGENTS.md`, plus `CLAUDE.md` when it
   exists and never references `AGENTS.md` (`agentFiles.claudeReferencesAgents` is false). Add one
   line to each, **outside** any
   `<!-- katana-skills:start -->` ... `<!-- katana-skills:end -->` block (before that block when it
   ends the file):

   ```markdown
   Infrastructure: `<infra-dir>` (Pulumi, <provider>). See `<runbook path>`. Agents never run `pulumi up`.
   ```

## 9. Report

- The files created and changed (`git status --short`); nothing is committed.
- The next commands, from the runbook: credentials to set, stacks to create (unless step 7 did),
  `pulumi preview`, then `pulumi up` **by the user**.
- With CI: the secrets, the `PULUMI_STACK_BASE` variable and the GitHub Environments to create.
- Every **verify** item from the card and what was found, and any test changed in step 5.
- Re-running this skill now stops at the new `Pulumi.yaml`; later changes go through
  `pulumi-best-practices` and the runbook's "Changing it later".
