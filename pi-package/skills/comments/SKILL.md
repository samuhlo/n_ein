---
name: comments
description: n_ein comment style (file headers, tags such as [FLOW], short MOTIVE -> notes). Use when writing or reviewing code comments, in TypeScript, Go or any other language.
---

# Comments that help walk the code

Comment the decisions, rules and traps a reader cannot easily infer; let clear names carry the obvious lines. In non-trivial files, a short header and sections make the flow findable. The same header serves every language, `.vue` included.

```ts
// =============================================================================
// [FLOW] RESUME WORK
// Recovers what is pending and checks the evidence against the current files.
// =============================================================================

// BLINDAJE -> A later edit invalidates the earlier check.
```

## Tags

A bracketed tag says what a block is about, when that orients the reader.

- **Navigation**, on a header or a section: `[CORE]` main logic, `[FLOW]` execution flow, `[AUTH]` authentication or permissions, `[DATA]` data transformation, `[API]` external calls, `[DB]` database access, `[CACHE]` cache behaviour, `[UI]` interface logic, `[LAYOUT]` layout structure.
- **State**, on one line or block, so `rg '\[HACK\]'` lists them: `[NOTE]` context worth keeping, `[TODO]` pending work, `[FIX]` known bug or its correction, `[HACK]` workaround forced from outside, `[DEPRECATED]` do not use.

The list suggests: a tag of your own that orients is as good.

## Motive words

A short note opens with an uppercase motive and `->` for cause and effect. The word names the kind of decision, so the reader knows it before reading the sentence:

| Word | The decision it marks |
|---|---|
| `BLINDAJE` | Defence against something that fails outside: fallback, odd input, a race |
| `GUARD` | A permission, visibility or flow condition |
| `CORTE` | Early return or stop |
| `FAIL CLOSED` | When in doubt, refuse |
| `RUIDO` | Dedupe, debounce, drop what is surplus |
| `FORGE` | Normalization or transformation |
| `BUNKER` | A stable zone to leave as it is without a reason |
| `FRICTION CUT` | A shortcut that saves the user or the developer a step |

Pick the most specific word; `BLINDAJE` only when the others do not fit. The words keep this spelling in every language. Use one for a real decision, at most one per logical block; a note that fits no word is written plain.

## Scope

Headers only for files that deserve them; no emojis, no filler. Write comments in the file's language and follow its conventions. Apply the style to new code and the blocks you touch; leave untouched files and generated code as they are.

In Go, keep doc comments and directives valid: the visual tags sit next to them, never replace them.
