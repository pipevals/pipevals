# Benchmarks

The `bench/` scripts measure how pipevals' run engine and API scale. They write to the database, so they refuse to run unless `DATABASE_URL` points at this machine, and they delete the pipelines and datasets they create. They need the seeded demo organization (`bun run db:seed`).

| Script                      | Layer                                                            | Needs                                                             |
| --------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------- |
| `bun bench/walker.ts`       | The walker's orchestration, in memory                            | Nothing                                                           |
| `bun bench/persistence.ts`  | The walker with pipevals' Postgres persistence                   | Local Postgres                                                    |
| `bun bench/eval-refresh.ts` | Finishing eval-run items, which refreshes the eval run each time | Local Postgres                                                    |
| `bun bench/http.ts`         | Runs, eval runs and read endpoints over HTTP                     | A production build on port 3000: `bun run build && bun run start` |

`bun run bench` runs the first three; `bun run bench:http` runs the last. Each prints Markdown tables.

Local numbers are a floor. On Vercel, each Workflow step is a queue delivery to a function, and Neon is a network hop away, so absolute times are higher. What carries over is how each cost grows with the size of a run or an eval run.

## Baseline, 2026-11-28

Apple M1 Max, 64 GB, Bun 1.4.5, PostgreSQL 18.7 (Postgres.app), Workflow 5.8 local world, `@pipevals/workflow-walker` 0.2.0. Every node is a `transform` step.

### Walker orchestration, in memory

| graph         | nodes | edges | median per run | p95 per run | per node |
| ------------- | ----- | ----- | -------------- | ----------- | -------- |
| chain 10      | 10    | 9     | 37 µs          | 72 µs       | 4 µs     |
| chain 100     | 100   | 99    | 170 µs         | 615 µs      | 2 µs     |
| fan-out 10    | 12    | 20    | 20 µs          | 33 µs       | 2 µs     |
| fan-out 100   | 102   | 200   | 140 µs         | 469 µs      | 1 µs     |
| layered 10×10 | 100   | 900   | 376 µs         | 820 µs      | 4 µs     |

The walker costs a few microseconds per node, even with 900 edges.

### One run at a time, local Postgres

| graph      | nodes | median per run | p95 per run | per node |
| ---------- | ----- | -------------- | ----------- | -------- |
| chain 1    | 1     | 5.1 ms         | 8.0 ms      | 5.1 ms   |
| chain 10   | 10    | 20 ms          | 28 ms       | 2.0 ms   |
| chain 50   | 50    | 27 ms          | 61 ms       | 533 µs   |
| fan-out 20 | 22    | 5.8 ms         | 7.7 ms      | 264 µs   |

The first rows include the connection pool warming up; a warm node costs about half a millisecond of database work, two writes.

### 100 runs of a 5-node chain (DB pool: 10)

| runs in flight | runs | total  | runs per second |
| -------------- | ---- | ------ | --------------- |
| 1              | 100  | 330 ms | 303             |
| 5              | 100  | 136 ms | 736             |
| 10             | 100  | 117 ms | 858             |
| 25             | 100  | 122 ms | 817             |

Throughput levels off at the pool size.

### Finishing eval-run items, 10 at a time, local Postgres

| items | all items finished in | median update | p95 update | max update |
| ----- | --------------------- | ------------- | ---------- | ---------- |
| 100   | 257 ms                | 4.2 ms        | 173 ms     | 192 ms     |
| 500   | 534 ms                | 8.4 ms        | 27 ms      | 43 ms      |
| 1000  | 1.05 s                | 12 ms         | 21 ms      | 34 ms      |
| 2000  | 2.98 s                | 14 ms         | 25 ms      | 46 ms      |

Each finished item locks the eval run and reads every item's status, so an update gets slower as the eval run grows, and the updates queue behind the lock. The 100-item p95 is the pool warming up.

### One run end to end, local Workflow world

| nodes | median run | p95 run | per node |
| ----- | ---------- | ------- | -------- |
| 1     | 67 ms      | 88 ms   | 67 ms    |
| 5     | 101 ms     | 109 ms  | 20 ms    |
| 20    | 253 ms     | 292 ms  | 13 ms    |

About 50 ms to start and finish a run, then about 10 ms per node: each persistence call and step is a Workflow step.

### Eval runs of a 3-node chain, local Workflow world

| items | POST returned after | last item finished after | items per second | status              |
| ----- | ------------------- | ------------------------ | ---------------- | ------------------- |
| 10    | 374 ms              | 443 ms                   | 22.6             | completed (10/10)   |
| 100   | 2.95 s              | 3.04 s                   | 32.9             | completed (100/100) |
| 500   | 14.57 s             | 14.66 s                  | 34.1             | completed (500/500) |

**The bottleneck.** `POST /eval-runs` starts every item's workflow before it responds, three at a time (`DB_POOL_MAX / 3`), at about 29 ms per item. The items themselves finish almost as soon as the POST returns. The request grows with the dataset: about 30 s for 1,000 items here, more on Vercel where each `start()` is a network call, and past the function's 300 s limit somewhere in the thousands, which would leave the remaining items pending forever.

### Read endpoints, 1,000 ad-hoc runs + a 1,000-item eval run

| endpoint                                  | median | p95    | response |
| ----------------------------------------- | ------ | ------ | -------- |
| Metrics page runs (scope=all, latest 200) | 25 ms  | 45 ms  | 72 kB    |
| Runs list (latest 200)                    | 5.5 ms | 7.0 ms | 81 kB    |
| Eval run detail (latest 200 items)        | 10 ms  | 36 ms  | 81 kB    |
| Eval run metrics (all 1,000 items)        | 31 ms  | 33 ms  | 379 kB   |
| Eval runs list                            | 4.4 ms | 64 ms  | 370 B    |

Step outputs here are the size of a real generate → judge → capture run. The read paths are fine at this scale. The eval-run metrics route has no limit, so its response grows by about 380 bytes per item.

## Eval runs start in the background, 2026-11-28

`POST /eval-runs` now creates the eval run and its item runs, starts one starter workflow and returns. The starter starts the items in passes of 50, one Workflow step each, ten starts at a time, and records each group's workflow ids in one update. Same machine and session, old route against new:

| items | old: POST returned after | old: last item finished | new: POST returned after | new: last item finished |
| ----- | ------------------------ | ----------------------- | ------------------------ | ----------------------- |
| 10    | 323 ms                   | 483 ms                  | 58 ms                    | 1.24 s                  |
| 100   | 3.10 s                   | 3.16 s                  | 78 ms                    | 3.75 s                  |
| 500   | 15.02 s                  | 15.07 s                 | 134 ms                   | 16.81 s                 |
| 1000  | 29.57 s                  | 29.73 s                 | 168 ms                   | 33.80 s                 |

The request no longer grows with the dataset, so it can't hit the function time limit. The whole eval run takes 12 to 18% longer here, plus most of a second for small ones while the starter gets going. Locally every item and every pass shares one process and one 10-connection pool, and the local world runs about 30 items a second on this machine whoever starts them. Starting 25 at a time instead of 10 made no difference (34.7 s for 1,000 items). On Vercel the items run on their own function instances, so the starts were the limit there, not this machine.

Two things the investigation turned up:

- Recording each started item's workflow id with its own update made the passes queue behind the running items' writes on the shared pool: 500 items took 24.8 s. One update per group of ten brought it back to 16.8 s.
- A refresh at the end of the POST would block it until the items finished: its transaction waits for an idle pool connection, and the running items keep every connection busy. The POST now saves the eval run's status before it starts the starter.
