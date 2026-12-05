# Software Factory Agent Guidance

## Canonical software-factory rules

This repository is managed by the homelab software factory. Factory-wide instructions
take precedence over repository-local guidance:

- Working agreement:
  https://raw.githubusercontent.com/beckandwhite/homelab/main/sw_factory/AGENT_RULES.md
- Board lifecycle and label taxonomy:
  https://raw.githubusercontent.com/beckandwhite/homelab/main/sw_factory/standards/BOARD_STANDARD.md
- Task sizing:
  https://raw.githubusercontent.com/beckandwhite/homelab/main/sw_factory/standards/SIZING_GUIDE.md
- Repository override pattern:
  https://raw.githubusercontent.com/beckandwhite/homelab/main/sw_factory/agent-rules-repo-override.example.md

Follow the factory working agreement for claiming issues, branch use, commits, PRs,
auto-merge, failure handling, labels, and never/always rules. If repository-local
guidance differs from those canonical documents, stop and update this file or add a
genuinely repo-specific rule under `.sw_factory/AGENT_RULES.md`; do not improvise
around the conflict.

## VirtualWardrobe-specific guidance

### Source of truth

GitHub is the operational source of truth for work-item state:

- Issues: https://github.com/beckandwhite/VirtualWardrobe/issues
- Project: https://github.com/users/beckandwhite/projects/1
- Milestones, labels, comments, issue state, and `Board Status` are read from GitHub.
- GitHub issue bodies are the only full work-item specifications. Do not infer current status from
  local summaries when GitHub disagrees.
- Keep concise implementation status, dependencies, and durable decisions in the local backlog,
  handoff, and decision log; update the GitHub issue body first for work-item definition changes.

### Start here

From the repository root:

```powershell
$repo = 'beckandwhite/VirtualWardrobe'
gh issue list --repo $repo --state all --limit 100 --json number,title,state,milestone,labels
$project = gh project view 1 --owner beckandwhite --format json
gh project item-list 1 --owner beckandwhite --limit 100 --format json
```

Filter the live backlog by milestone:

```powershell
gh issue list --repo $repo --milestone 'M5 Devops' --state all --limit 100 --json number,title,url
```

### Updating work items

- Use `gh issue edit` or `gh api` for live issue title, body, milestone, labels, comments, and
  open/closed state.
- Use `gh project item-edit` for the custom `Board Status` single-select field. Its options are
  `Ideas`, `Planning / Grilling`, `Ready for AI`, `In Progress`, `Done` (see the option
  IDs below; re-list with `gh project field-list` if an edit is rejected).
- Add missing issue cards with `gh project item-add 1 --owner beckandwhite --url <issue-url>`.
- Prefer issue numbers and URLs over title matching because titles can be renamed.
- Run `node scripts/gh-bootstrap.mjs` only to reconcile milestones, labels, and project cards; issue
  bodies and issue creation are managed directly in GitHub.

### `Board Status` field (live IDs)

`Board Status` is a single-select project field. Current options (re-list with
`gh project field-list 1 --owner beckandwhite --format json` if an edit is rejected — IDs can change):

| Status            | Option ID  |
| ----------------- | ---------- |
| Ideas             | `4adff264` |
| Planning/Grilling | `f75ad846` |
| Ready for AI      | `a3f2ea0b` |
| In Progress       | `47fc9ee4` |
| Done              | `98236657` |

- Project ID: `PVT_kwHOA6-ZGM4BkOSP`
- `Board Status` field ID: `PVTSSF_lAHOA6-ZGM4BkOSPzhi_onA`

Resolve a card's item ID from an issue number:

```bash
item_id() { gh project item-list 1 --owner beckandwhite --limit 200 --format json \
  | node -e 'const d=JSON.parse(require("fs").readFileSync(0));const i=d.items.find(x=>x.content&&x.content.number===+process.argv[1]);console.log(i?i.id:"")' "$1"; }
```

### Autonomous lifecycle

Use the factory lifecycle in `AGENT_RULES.md`, not repository-specific lifecycle
instructions. The dispatcher-created branch, canonical claim labels, conventional
commits, PR body, auto-merge, failure comment, and human-review flow all apply.

This repository's project uses these IDs for board updates:

- Project: `PVT_kwHOA6-ZGM4BkOSP`
- Board Status field: `PVTSSF_lAHOA6-ZGM4BkOSPzhi_onA`
- Ideas: `4adff264`
- Planning/Grilling: `f75ad846`
- Ready for AI: `a3f2ea0b`
- In Progress: `47fc9ee4`
- Done: `98236657`

Use factory label names: `autonomous`, `in-progress`, `human-review`,
`autonomous-pr`, and exactly one of `XS`, `S`, `M`, `L`, `XL`.

### Planning edits

When adding or renaming a work item:

1. Update the GitHub issue first, including its body, milestone, labels, and state.
2. Update the concise local summary and the ledger in `Plans/02-product-backlog.md` when identifiers or durable status change.
3. Record material implementation decisions in `Plans/00-decisions-and-log.md`.
4. Verify issue count, project-card count, milestone assignment, and live body state.

Do not create a second issue to repair a title or milestone mistake. Edit the existing issue.
