---
name: previewer
description: Run p_reviewer on a work branch or a stacked PR chain and apply the findings the user selected in it. Use when the user says «aplica la revisión», "apply the review" or similar, accepts the reviewer, or asks to review a branch or PR chain with p_reviewer.
---

# p_reviewer

p_reviewer reviews a work branch in a disposable copy and keeps one session per branch: a plain tour of the change, findings with cited lines and probes it reran itself, and the user's rating and selection of each finding. The user decides what is valid; you apply only what they selected.

## Open the reviewer

1. Commit the work first: p_reviewer reviews commits, not uncommitted changes. It finds the job's work document among the commits it reviews; an ignored or uncommitted `WORK.md` from older projects still reaches it from the working tree.
2. From the project, run `"$N_EIN_ROOT/bin/n-ein-previewer" review` with a timeout of 25 minutes. It takes a few minutes and one model run. When it ends it opens the reviewer, a terminal UI: inside Herdr, in a new focused tab; elsewhere, its last line says how to open it.
3. Report briefly: the model that reviewed (when its output says the fallback model reviewed, say which model was asked for and why it could not), the summary and the specification it judged against (or that it had none), then each finding with its status (new, still present, resolved, not checked), whether it is a security finding and whether it was already there before the branch, and its evidence: explicit reproduction, check passed, inapplicable scenario, execution error or inconclusive result. A legacy exit code alone proves neither a defect nor a fix. A resolution based only on current code inspection must say so. Relay the line it prints about where the reviewer opened: the user reads the tour, rates and selects there. Do not start fixing anything.

To show an existing review again without running a new one, run `"$N_EIN_ROOT/bin/n-ein-previewer" open` and relay what it prints: it opens the reviewer in a Herdr tab, focuses the one already showing this branch, or says what to type in a terminal.

## Apply the review

1. From the project, run `"$N_EIN_ROOT/bin/n-ein-previewer" handoff`.
2. Follow what it prints: one task per selected finding in the work document and no others, reproduce before fixing, one commit per task. A finding that does not reproduce is reported back with the evidence, not fixed.
3. If nothing is selected, or there is no session for the branch, say so and stop.

The reviewer can send that phrase for the user: its `a` key, after they confirm, types «aplica la revisión» (or the chain's) into the session that opened it. Treat it exactly as if the user had typed it.

Asking to apply the review authorizes fixing exactly the selected findings on this branch. Merging, pushing and pull requests still wait for the user.

## Review a PR chain

To review stacked branches or PRs as a chain, reopen a saved chain or apply a chain's review, follow [CHAINS.md](CHAINS.md).
