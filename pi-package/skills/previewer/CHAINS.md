# Reviewing a PR chain

When the user asks for a chain, establish the intended ordered branches and PR bases from the current task or connected PR metadata. Do not guess the chain from every local branch. Ask only if its membership is genuinely ambiguous. GitHub is optional; local refs are sufficient. Fetch missing commits through the normal authorized read workflow when needed; never merge the branches to review them.

Prepare a temporary JSON manifest outside the project's tracked files:

```json
{"name":"feature-series","base":"main","steps":[
  {"name":"PR 1","head":"feature/one","prUrl":"https://github.com/owner/repo/pull/1"},
  {"name":"PR 2","base":"feature/one","head":"feature/two"}
]}
```

Each step's base defaults to the preceding head; an explicit base must match it. Run `"$N_EIN_ROOT/bin/n-ein-previewer" chain --file <path> --plan` to validate all ranges without inference or creating a session. Explain briefly that N stages mean N incremental reviews plus one integration review, then run the same command without `--plan` within the user's requested review scope. Allow for multiple sequential runs, not a single branch timeout; keep reporting progress. Nothing launches automatically at task closure.

The command freezes all SHAs, shares one session and preserves thread decisions. Repeating the same manifest and reviewer resumes unfinished stages without charging for completed ones. `--again` explicitly reruns a complete snapshot; changed refs or reviewer code create a new snapshot. Report partial results as partial. A moved ref does not make the saved snapshot a review of its new tip.

Use `chains` to list saved chains and `open --chain <name>` to return to the balance without inference. A stage opened from the reviewer's chain view shows its evidence read-only; rate and select in the current balance. "First detected in PR 2" is evidence of detection, not proof that PR 2 introduced the defect.

When applying a chain review, use `handoff --chain <name>` and follow its final-head target and history. Preserve existing work when establishing the correct work branch; never apply it to an earlier PR merely because it is checked out. Only the user's selected, unresolved findings are in scope. An unchecked selection remains marked for reproduction. Offer to re-review the chain after authorized corrections, and run it when requested or already authorized within the task; merging, pushing and publication still require their own instruction.
