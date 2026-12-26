# Manual GitHub commands

Use these commands for manual setup. Skip creation steps for resources that already exist.
**First:** `gh auth login -h github.com` with token scopes `repo, project, public_repo`.

## Repo
```bash
gh repo create VirtualWardrobe --private \
  --description "Local-first virtual wardrobe + pose-aware try-on (Expo)."
```
(If the folder already has a remote, push instead: `git remote add origin https://github.com/<handle>/VirtualWardrobe.git`.)

## Milestones
```bash
for title in "M0 Foundations" "M1 Wardrobe" "M2 Try-On" "M3 Native+Polish" \
  "M4 QA" "M5 Devops" "M6 Language & i18n"; do
  gh api repos/beckandwhite/VirtualWardrobe/milestones --method POST -f title="$title"
done
```

## Labels
```bash
for l in feat ux ml debt docs spike tooling qa coverage M0 M1 M2 M3 M4 M5 M6; do
  gh label create "$l" --description "$l" --color 0e639c 2>/dev/null || true
done
```

## Issues
Issue bodies are authored directly in GitHub. Create or edit them with `gh issue create` / `gh issue edit`; local issue-body files are intentionally not maintained.
```bash
gh issue create --repo beckandwhite/VirtualWardrobe \
  --title "M0-1 · Initialize Expo + TS strict + Expo Router + lint/format" \
  --body "Describe the scope, acceptance criteria, affected files, and verification here." \
  --milestone "M0 Foundations" --label "feat,M0"
# ...repeat for M0-2, M0-3, M0-4, M1-1..1-4, M2-1..2-4, M3-1..3-4
```

## Board (GitHub Projects v2)
```bash
gh project create --owner beckandwhite --title VirtualWardrobe
# Use the project NUMBER returned by creation (the existing project is 1):
gh project item-add 1 --owner beckandwhite \
  --url https://github.com/beckandwhite/VirtualWardrobe/issues/1
```
Inspect the live fields before moving cards:

```bash
gh project field-list 1 --owner beckandwhite --format json
gh project item-list 1 --owner beckandwhite --limit 200 --format json
```

Use `gh project item-edit` with the item ID, project ID, field ID, and option ID;
see `AGENTS.md` for the operational status workflow. Project numbers and GraphQL
IDs are not interchangeable. These creation examples are not a request to
recreate existing milestones, issues, or the project.
