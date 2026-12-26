# GitHub Setup (the one manual unblock)

The machine is authenticated to the **personal** `github.com` account (beckandwhite@gmail.com),
and the setup below has been completed there.

## 1. Add the personal github.com auth (one-time)
```bash
gh auth logout -h github.tools.sap   # optional: stop using corporate by default
gh auth login -h github.com
# choose "HTTPS", "Authenticate GitHib.com... via a browser", sign in as beckandwhite
# ensure token scopes include:  repo, project, public_repo, read:org (min: repo + project)
gh auth status -h github.com
gh api user    # should print login: beckandwhite-ish, site = github.com
```

## 2. Inspect the existing board, milestones, labels, and issues
The project already exists. Read its current state before changing it:
```bash
gh issue list --repo beckandwhite/VirtualWardrobe --state all --limit 200
gh project view 1 --owner beckandwhite --format json
gh project field-list 1 --owner beckandwhite --format json
gh project item-list 1 --owner beckandwhite --limit 200 --format json
```
Manual creation commands are documented in `scripts/gh-commands.md`; use them
only for missing resources. Issue bodies are created and edited directly in
GitHub, not by `scripts/gh-bootstrap.mjs`.

The legacy bootstrap script reconciles milestones, labels, and project cards;
it does not create or overwrite issue bodies. Its final `M0-1` card-edit invocation
uses obsolete CLI flags, and its dry-run path does not simulate captured API
responses. Do not treat a printed "Done" or dry-run output as proof of successful
reconciliation; prefer the explicit read commands above and targeted edits.

## 3. Verify
- `gh project list` shows `VirtualWardrobe`.
- Compare issue and project-card results; counts and work-item statuses change as work ships.
- Board is at `https://github.com/users/beckandwhite/projects/1`.

## Notes
- `gh project` requires the `project` scope on the token (it's the #1 gotcha).
- GitHub Projects v2 is used. The operational `Status` field has `Ideas`,
  `Planning/Grilling`, `Ready to pickup`, `In Progress`, and `Done` (see `AGENTS.md`).
  The legacy custom `Board Status` field remains with `Backlog`, `To Do`,
  `In Progress`, `Done`, and `Shipped`; it is a different field with different IDs.
- Inspect existing resources before manual creation; do not create duplicate issues to repair metadata.

## Conventions

- **GitHub issues are the source of truth for work items.** Creating a local `Plans/issues/*.md`
  file is not required and should not be committed. The GH issue body holds the full spec;
  `Plans/00-decisions-and-log.md` holds build-time decisions. Local files in `Plans/issues/` are scratch
  only — delete or gitignore them after the issue is created on GitHub.

The issue-number mapping (work item → GH #) is maintained in `Plans/02-product-backlog.md`
as a `GH #` column on each milestone table. Update it there when new issues are created.
