# Design

## Run sequence

1. Refuse the step unless `SANDBOX_STEPS=enabled`, with a `FatalError`.
2. Resolve `env` secrets, then call `Sandbox.create`:
   - `runtime` is `node24` or `python3.13`.
   - The sandbox's `timeout` is the step's `timeout` plus 60 seconds for setup.
   - `networkPolicy` is `"deny-all"`, or `{ allow: allowDomains }`.

   A creation failure is a `RetryableError`, so a capacity or quota error is retried.
3. Write `input.json`, your code (`main.mjs` or `main.py`) and the fixed wrapper (`run.mjs` or `run.py`).
4. Call `runCommand({ cmd, args, env, signal: AbortSignal.timeout(timeout) })`. The command starts the wrapper through `sh`, with its output in `stdout.txt` and `stderr.txt`, because the SDK keeps all that arrives here in memory.
   - An abort throws `SandboxTimeoutError` as a `FatalError`.
   - A non-zero exit throws a `FatalError` with the last 4 KB of stderr and stdout, secrets redacted.
5. Read `result.json`. A non-object result becomes `{ value }`.
6. Stop the sandbox in `finally`, whatever happened.

## Wrappers

```js
// run.mjs
import { readFile, writeFile } from "node:fs/promises";
import main from "./main.mjs";
const input = JSON.parse(await readFile("input.json", "utf8"));
if (typeof main !== "function") throw new Error("main.mjs must export a default function");
await writeFile("result.json", JSON.stringify((await main(input)) ?? null));
```

```python
# run.py
import asyncio, inspect, json
from main import main
with open("input.json") as f: data = json.load(f)
result = main(data)
if inspect.isawaitable(result): result = asyncio.run(result)
with open("result.json", "w") as f: json.dump(result, f)
```

Your code becomes its own module, unchanged, so indentation and multi-line strings behave as you wrote them.

## Cost

Each run of the step starts one sandbox. A deployment-wide switch keeps the cost in the operator's hands until per-organization quotas exist. The editor states that each run starts a billable sandbox.

## Decided

- **One switch for the deployment.** `SANDBOX_STEPS` is enough while one operator pays for every organization. Hosted multi-tenant use would need a per-organization setting and a quota, in a later change.
- **No sandbox reuse.** An eval run could run all its items in one sandbox, which would be faster and cheaper, but items would no longer be isolated from each other, and the walker runs items as separate workflows. Out of scope.
