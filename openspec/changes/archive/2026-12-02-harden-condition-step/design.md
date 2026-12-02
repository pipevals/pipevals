# Design

## Expression language

```
expr       := or
or         := and ("||" and)*
and        := unary ("&&" unary)*
unary      := "!" unary | comparison
comparison := operand (("==" | "!=" | ">" | "<" | ">=" | "<=") operand)?
operand    := literal | path | "(" expr ")"
literal    := number | string | "true" | "false" | "null"
path       := ("steps" | "trigger") ("." name | "[" (number | string) "]")+
```

- A tokenizer reads strings with `\"` and `\'` escapes before it looks for operators, which fixes the operator-inside-a-string bug.
- A bare operand without a comparison must be a boolean, as in `steps.review.scores.approved`.
- Paths resolve segment by segment, reading only own properties, so `constructor` or `__proto__` never resolve. A missing path fails the step with the walker's `DotPathError`, as it does in other steps, rather than becoming `null`.
- `lib/pipeline/expression.ts` exports `parse(text)`, which returns an AST or an error with an offset, and `evaluate(ast, context)`. The editor uses `parse` and the handler uses both.

## Skipped branches in the run viewer

The walker doesn't record steps it skips, so nodes on the branch not taken showed as "Pending" in a finished run, against the run viewer spec. The viewer now works out skipped nodes with the walker's own `BranchResolver`, and the run summary counts them.

## Types

- `==` and `!=` are strict: `1 == "1"` is false.
- `>`, `<`, `>=` and `<=` need two numbers or two strings. Anything else throws `FatalError("Cannot compare string with number in steps.x.y > 0.5")`. A retry can't fix a type error, so it shouldn't be retried.
- `&&`, `||` and `!` need booleans. Using a number as a condition is an error, not truthiness.

## Branches

The config stays `{ expression, handles }`, so stored pipelines need no migration. The editor shows the two entries as "When true" and "When false" labels. Edges already use the labels as `sourceHandle`, so renaming a label in the editor also updates its edges.

## Decided

- **Two outputs only.** A future "switch" step could pick one of N labelled outputs by value. It's out of scope here; the condition step stays true/false.
