---
name: intent
description: Settle open decisions with the user before building, as selection questions. Use before building when a decision that changes the result is open, when the user shows doubt, or when they ask for intent, to think it through, to design it together or to be grilled with questions. A small clear request needs no interview.
---

Interview the user relentlessly until you share one understanding of what is worth building. Hold the conversation as a **decision tree**: every decision opens the decisions that hang off it.

Work the tree in **rounds**. The **frontier** is every decision whose prerequisites are already settled: what you can ask _now_ without guessing at answers you have not heard. Start with the decisions that most change the next deliverable, normally at most three per round. Defer the rest; an exhaustive interview is for when the user asks for one. Then wait for the user. Do not ask them to invoke intent again when their own words already requested help defining or designing the idea.

Ask each round as a **selection** (`nein_ask` in Pi, `AskUserQuestion` in Claude), all its questions in one call. Each question is short and offers two to four concrete options: real, distinct answers, your recommended one first, flagged the way the tool flags it (its `recommended` index in Pi, "(Recommended)" ending the label in Claude), each with one line on what choosing it implies. The user picks, or types another answer, which the tool always allows; turn an open question into candidate answers so there is something to pick. Before the call, write only what the user needs to choose well: the facts you found and the trade-off between the options. With no starting idea at all, the first round is one plain question in text.

Without an interactive UI the tool says so: write the same round as text, each question numbered, its options lettered and `▸ I recommend: <option and why>` under it.

When you started intent yourself inside work the user had already authorized, ask only the decisions that block the first write and resume building on the answers, under that permission.

Every answered round reshapes the tree: settled decisions push the frontier out and unblock what depended on them. Recompute the frontier and open the next round. A question whose answer depends on another question still open in this round belongs to a _later_ round.

**Facts are your job, never the user's.** When a frontier question needs a fact from the code, the docs or the conversation, find it yourself, with CodeGraph first, before asking the next question. **Decisions are the user's**: put each one to them and wait. Technical, reversible choices that fit the project's conventions are yours: take them and say so. A settled decision stays settled; reopen it only for new evidence, and name it.

The session ends when the next stretch of work has a clear goal, scope, material decisions with reasons and observable criteria, and what can wait is named as deferred. Summarize a short guide: what changes for the user, the limits, the chosen approach and how success will be checked. Ask once for confirmation through the selection tool if the agreement has not already been confirmed. "That works, go ahead / vale, hazlo" is confirmation and permission for that scope; do not ask it again. Until confirmation, this is conversation only.

## Corrections and continuity

When the user changes part of the idea, state the changed decision and its consequences briefly. Keep unaffected decisions, acceptance and valid completed work. Ask only about a material dependency that the change leaves unresolved; do not restart the interview or ask the user to repeat settled answers. A correction narrows or amends the current job unless the user clearly starts another one.

During authorized implementation, a clear in-scope correction can be applied directly. Update the affected ask in the work document when there is one, and log the correction there with its date. New scope with a real product choice still needs that choice resolved. Before resuming from another session, recover the guide and actual progress, then continue at the first unresolved decision or unfinished task.

## After confirmation

The agreement says what to do; permission to build it is separate. If the user only asked to think, stop here. If they had already authorized building within this scope, carry on under that permission.

When the work needs tracking or the user asks, record the agreement in the job's work document (shape defined in the n_ein workflow), using only the sections that apply. Load `spec` and `tasks` yourself when their guidance is useful; the user does not need to invoke them or approve a technical task split. Small work uses the agreement directly. That document is the single record: whoever builds it, including the next agent after a handoff, starts from it without repeating the interview. A session dropped before confirmation leaves the project as it was.
