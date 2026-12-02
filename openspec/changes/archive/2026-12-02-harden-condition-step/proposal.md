# Proposal

## Why

The condition step is built and registered, but the palette shows it as "Coming soon", and it isn't ready:

- **The parser can misread expressions.** It takes the first operator it finds anywhere in the text, so `steps.judge.object.verdict == ">="` splits on the `>=` inside the quoted string.
- **It allows one comparison only.** You can't write "score above 0.6 and verdict is pass".
- **Mismatched types pass silently.** `>` between a string and a number goes through JavaScript coercion instead of failing.
- **The editor and handler disagree.** The editor lets you add more than two output handles, but the handler only ever picks the first or the second.
- **Errors appear only when a run fails.** The editor doesn't check expressions as you type.

The palette spec already lists Condition as available, so the "Coming soon" flag is also drift from the spec.

## What Changes

- A small expression language with a real tokenizer and parser, and no `eval`:
  - comparisons `==`, `!=`, `>`, `<`, `>=`, `<=`
  - `&&`, `||`, `!` and parentheses
  - number, string, `true`, `false` and `null` literals
  - `steps.…` and `trigger.…` dot-paths, including the walker's bracket form
- Ordering comparisons require two numbers or two strings, and equality is strict. Any other combination fails the step with a message that names both types.
- A condition has exactly two branches, true and false, each with an editable label. The editor drops "add handle".
- The editor parses the expression on every change and shows the first error with its position. Saving a pipeline with an unparsable expression is refused.
- The palette offers Condition.

## Capabilities

### New Capabilities

### Modified Capabilities
- `step-registry`: the condition step's expression language, types and branches.
- `pipeline-builder-ui`: the condition config panel, and Condition in the palette.

## Impact

- `lib/pipeline/steps/condition.ts` and a new `lib/pipeline/expression.ts` (parser and evaluator, shared by the step and the editor).
- `components/pipeline/config-panel.tsx` (`ConditionFields`), `components/pipeline/node-palette.tsx`, and pipeline save validation.
- Stored conditions with more than two handles keep working. The handler uses the first two, as today, and the editor shows only those two.
