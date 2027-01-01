import { afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import {
  setupMocks,
  setActiveHeaders,
  createApiKeyForUser,
  createAuthenticatedUser,
  type TestContext,
} from "./setup";

const { db: testDb } = await setupMocks();

const { DELETE: deletePipeline } = await import("@/app/api/pipelines/[id]/route");
const { POST: triggerRun } = await import("@/app/api/pipelines/[id]/runs/route");
const { POST: triggerEvalRun } = await import("@/app/api/pipelines/[id]/eval-runs/route");
const { datasetItems, datasets, evalRuns, pipelineNodes, pipelineRuns, pipelines, runCounts } =
  await import("@/lib/db/pipeline-schema");

const LIMIT = 2000;
const MIDNIGHT = "The count begins again at 00:00 UTC.";

let ctx: TestContext;
let pipelineId: string;

async function seedPipeline({ userId, organizationId }: TestContext) {
  const id = crypto.randomUUID();
  await testDb
    .insert(pipelines)
    .values({ id, name: "Allowance", slug: id, organizationId, createdBy: userId });
  await testDb
    .insert(pipelineNodes)
    .values({ pipelineId: id, type: "transform", label: "Step", slug: "step", config: {} });
  return id;
}

async function seedDataset(items: number) {
  const [{ id }] = await testDb
    .insert(datasets)
    .values({
      name: `${items} items`,
      schema: {},
      organizationId: ctx.organizationId,
      createdBy: ctx.userId,
    })
    .returning({ id: datasets.id });
  await testDb.execute(sql`
    insert into ${datasetItems} (id, dataset_id, data, index)
    select gen_random_uuid()::text, ${id}, '{}', i from generate_series(1, ${items}) as i
  `);
  return id;
}

const post = (body: unknown) =>
  new Request("http://localhost", { method: "POST", body: JSON.stringify(body) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const run = (id = pipelineId) => triggerRun(post({}), params(id));
const evaluate = (datasetId: string) => triggerEvalRun(post({ datasetId }), params(pipelineId));

/** What is counted for the organization, as [days ago, runs]. */
async function counted() {
  const rows = await testDb
    .select({
      daysAgo: sql<number>`(now() at time zone 'utc')::date - ${runCounts.day}`,
      runs: runCounts.runs,
    })
    .from(runCounts)
    .where(eq(runCounts.organizationId, ctx.organizationId));
  return rows.map(({ daysAgo, runs }) => [daysAgo, runs]);
}

async function startedBefore(runs: number, daysAgo = 0) {
  await testDb.insert(runCounts).values({
    organizationId: ctx.organizationId,
    day: sql`(now() at time zone 'utc')::date - ${daysAgo}::int`,
    runs,
  });
}

const stored = async () => ({
  evalRuns: await testDb.$count(evalRuns, eq(evalRuns.pipelineId, pipelineId)),
  runs: await testDb.$count(pipelineRuns, eq(pipelineRuns.pipelineId, pipelineId)),
});

describe("how many runs an organization can start in a day", () => {
  beforeAll(async () => {
    ctx = await createAuthenticatedUser();
  });

  beforeEach(async () => {
    setActiveHeaders(ctx.headers);
    pipelineId = await seedPipeline(ctx);
  });

  afterEach(async () => {
    await testDb.delete(runCounts);
  });

  test("counts a single run, and each item of an eval run", async () => {
    expect((await run()).status).toBe(202);
    expect(await counted()).toEqual([[0, 1]]);
    expect((await evaluate(await seedDataset(3))).status).toBe(202);
    expect(await counted()).toEqual([[0, 4]]);
  });

  test("the last runs of the day start, and the next one doesn't", async () => {
    await startedBefore(LIMIT - 2);

    expect((await run()).status).toBe(202);
    expect((await run()).status).toBe(202);
    const res = await run();

    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      error: `This would start 1 run, but your organization has none of today's 2,000 left. ${MIDNIGHT}`,
    });
    const seconds = Number(res.headers.get("Retry-After"));
    expect(seconds).toBeGreaterThan(0);
    expect(seconds).toBeLessThanOrEqual(24 * 60 * 60);
    expect(await stored()).toEqual({ evalRuns: 0, runs: 2 });
    expect(await counted()).toEqual([[0, LIMIT]]);
  });

  test("an eval run that goes past the limit is refused as a whole", async () => {
    await startedBefore(LIMIT - 2);

    const res = await evaluate(await seedDataset(3));

    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      error: `This would start 3 runs, but your organization has only 2 of today's 2,000 left. ${MIDNIGHT}`,
    });
    expect(await stored()).toEqual({ evalRuns: 0, runs: 0 });
    expect(await counted()).toEqual([[0, LIMIT - 2]]);
  });

  test("a dataset that no day has enough runs for is refused without a time to come back", async () => {
    const res = await evaluate(await seedDataset(LIMIT + 1));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "This would start 2,001 runs, but an organization can start at most 2,000 a day.",
    });
    expect(res.headers.get("Retry-After")).toBeNull();
    expect(await stored()).toEqual({ evalRuns: 0, runs: 0 });
    expect(await counted()).toEqual([]);
  });

  test("a dataset with a whole day's runs is taken", async () => {
    expect((await evaluate(await seedDataset(LIMIT))).status).toBe(202);
    expect(await stored()).toEqual({ evalRuns: 1, runs: LIMIT });
    expect(await counted()).toEqual([[0, LIMIT]]);
  });

  test("a new day begins the count again", async () => {
    await startedBefore(LIMIT, 1);
    expect((await run()).status).toBe(202);
    expect(await counted()).toEqual([[0, 1]]);
  });

  test("a request from just before midnight doesn't take the count back to yesterday", async () => {
    await startedBefore(5, -1);
    expect((await run()).status).toBe(202);
    expect(await counted()).toEqual([[-1, 6]]);
  });

  test("deleting the pipeline gives no runs back", async () => {
    expect((await run()).status).toBe(202);
    const res = await deletePipeline(
      new Request("http://localhost", { method: "DELETE" }),
      params(pipelineId),
    );
    expect(res.ok).toBe(true);
    expect(await stored()).toEqual({ evalRuns: 0, runs: 0 });
    expect(await counted()).toEqual([[0, 1]]);
  });

  test("an API key counts for the pipeline's organization", async () => {
    await startedBefore(LIMIT);
    const { apiKeyHeaders } = await createApiKeyForUser(ctx.headers);
    setActiveHeaders(apiKeyHeaders);
    expect((await run()).status).toBe(429);
  });

  test("another organization has a count of its own", async () => {
    await startedBefore(LIMIT);
    const other = await createAuthenticatedUser();
    setActiveHeaders(other.headers);
    expect((await run(await seedPipeline(other))).status).toBe(202);
  });
});
