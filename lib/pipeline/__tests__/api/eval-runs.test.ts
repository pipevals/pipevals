import { describe, expect, test, beforeAll, afterEach } from "bun:test";
import {
  setupMocks,
  setActiveHeaders,
  createAuthenticatedUser,
  createApiKeyForUser,
  createGuestApiKeyHeaders,
  type TestContext,
} from "./setup";
import { and, count, eq, isNotNull, sql } from "drizzle-orm";
import { endOf } from "../end-of";

const { db: testDb, mockWorkflowStart } = await setupMocks();

const { POST: createPipeline } = await import("@/app/api/pipelines/route");
const { PUT: updatePipeline } = await import("@/app/api/pipelines/[id]/route");
const { POST: createDataset } = await import("@/app/api/datasets/route");
const { POST: triggerEvalRun, GET: listEvalRuns } =
  await import("@/app/api/pipelines/[id]/eval-runs/route");
const { GET: getEvalRun } = await import("@/app/api/pipelines/[id]/eval-runs/[evalRunId]/route");
const { GET: getEvalRunMetrics } =
  await import("@/app/api/pipelines/[id]/eval-runs/[evalRunId]/metrics/route");
const { GET: getPipelineRun } = await import("@/app/api/pipelines/[id]/runs/[runId]/route");
const { GET: getRunMetrics } = await import("@/app/api/pipelines/[id]/runs/metrics/route");
const { datasetItems, evalRuns, pipelineRuns, pipelines, stepResults } =
  await import("@/lib/db/pipeline-schema");
const { startEvalRunWorkflow, startQueuedItems } =
  await import("@/lib/pipeline/walker/eval-run-starter");
const { ITEMS_PER_PASS } = await import("@/lib/pipeline/eval-run-items");
const { runPipelineWorkflow } = await import("@/lib/pipeline/walker/workflow");

let ctx: TestContext;
let pipelineId: string;
let datasetId: string;

function makePipelineParams(id: string) {
  return { params: Promise.resolve({ id }) };
}

function makeEvalRunParams(id: string, evalRunId: string) {
  return { params: Promise.resolve({ id, evalRunId }) };
}

function postJson(url: string, body: unknown) {
  return new Request(`http://localhost${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function putJson(body: unknown) {
  return new Request("http://localhost/api/pipelines/x", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("eval run API (PGlite integration)", () => {
  beforeAll(async () => {
    ctx = await createAuthenticatedUser();
    setActiveHeaders(ctx.headers);

    // Create a pipeline with a graph and triggerSchema
    const pRes = await createPipeline(
      postJson("/api/pipelines", {
        name: `Eval Pipeline ${crypto.randomUUID().slice(0, 8)}`,
      }),
    );
    const pData = await pRes.json();
    pipelineId = pData.id;

    const n1 = crypto.randomUUID();
    const n2 = crypto.randomUUID();
    await updatePipeline(
      putJson({
        nodes: [
          {
            id: n1,
            type: "api_request",
            position: { x: 0, y: 0 },
            data: { label: "Fetch" },
          },
          {
            id: n2,
            type: "transform",
            position: { x: 200, y: 0 },
            data: { label: "Map" },
          },
        ],
        edges: [{ id: crypto.randomUUID(), source: n1, target: n2 }],
        triggerSchema: { prompt: "", expected: "" },
      }),
      makePipelineParams(pipelineId),
    );

    // Create a compatible dataset
    const dRes = await createDataset(
      postJson("/api/datasets", {
        name: "Eval Test Set",
        schema: { prompt: "", expected: "" },
        items: [
          { prompt: "hello", expected: "Hi" },
          { prompt: "bye", expected: "Goodbye" },
          { prompt: "thanks", expected: "You're welcome" },
        ],
      }),
    );
    const dData = await dRes.json();
    datasetId = dData.id;
  });

  describe("POST /api/pipelines/:id/eval-runs", () => {
    test("202 triggers eval run and creates pipeline runs", async () => {
      const res = await triggerEvalRun(
        postJson(`/api/pipelines/${pipelineId}/eval-runs`, { datasetId }),
        makePipelineParams(pipelineId),
      );
      expect(res.status).toBe(202);
      const data = await res.json();
      expect(data.evalRunId).toBeDefined();

      // Verify the eval run was created with child runs
      const detailRes = await getEvalRun(
        new Request("http://localhost"),
        makeEvalRunParams(pipelineId, data.evalRunId),
      );
      expect(detailRes.status).toBe(200);
      const detail = await detailRes.json();
      expect(detail.totalItems).toBe(3);
      expect(detail.runs).toHaveLength(3);
      // Each run should have the correct trigger payload
      const payloads = detail.runs
        .map((r: { triggerPayload?: { prompt?: string } }) => r.triggerPayload?.prompt)
        .sort();
      expect(payloads).toEqual(["bye", "hello", "thanks"]);
    });

    test("400 on schema mismatch", async () => {
      // Create a dataset with different schema
      const dRes = await createDataset(
        postJson("/api/datasets", {
          name: "Mismatched",
          schema: { input: "" },
          items: [{ input: "test" }],
        }),
      );
      const { id: badDatasetId } = await dRes.json();

      const res = await triggerEvalRun(
        postJson(`/api/pipelines/${pipelineId}/eval-runs`, {
          datasetId: badDatasetId,
        }),
        makePipelineParams(pipelineId),
      );
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Schema mismatch");
    });

    test("400 on empty dataset", async () => {
      const dRes = await createDataset(
        postJson("/api/datasets", {
          name: "Empty",
          schema: { prompt: "", expected: "" },
        }),
      );
      const { id: emptyDatasetId } = await dRes.json();

      const res = await triggerEvalRun(
        postJson(`/api/pipelines/${pipelineId}/eval-runs`, {
          datasetId: emptyDatasetId,
        }),
        makePipelineParams(pipelineId),
      );
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("no items");
    });

    test("404 on nonexistent dataset", async () => {
      const res = await triggerEvalRun(
        postJson(`/api/pipelines/${pipelineId}/eval-runs`, {
          datasetId: "nonexistent",
        }),
        makePipelineParams(pipelineId),
      );
      expect(res.status).toBe(404);
    });

    test("more items than one statement takes values for all get their run", async () => {
      // Six values for each run, and Postgres takes 65,535 in a statement.
      const ITEMS = 11_000;
      const dRes = await createDataset(
        postJson("/api/datasets", {
          name: "Eleven thousand",
          schema: { prompt: "", expected: "" },
        }),
      );
      const { id: largeId } = await dRes.json();
      await testDb.execute(sql`
        insert into ${datasetItems} (id, dataset_id, data, index)
        select gen_random_uuid()::text, ${largeId}, '{"prompt":"p","expected":"e"}', i
        from generate_series(1, ${ITEMS}) as i
      `);

      const res = await triggerEvalRun(
        postJson(`/api/pipelines/${pipelineId}/eval-runs`, { datasetId: largeId }),
        makePipelineParams(pipelineId),
      );

      const stored = await testDb
        .select({ id: evalRuns.id, totalItems: evalRuns.totalItems, runs: count(pipelineRuns.id) })
        .from(evalRuns)
        .leftJoin(pipelineRuns, eq(pipelineRuns.evalRunId, evalRuns.id))
        .where(eq(evalRuns.datasetId, largeId))
        .groupBy(evalRuns.id);
      expect(stored).toEqual([{ id: expect.any(String), totalItems: ITEMS, runs: ITEMS }]);
      expect(res.status).toBe(202);
    });

    test("when its runs can't be stored, no eval run is left behind", async () => {
      const stored = () => testDb.$count(evalRuns, eq(evalRuns.datasetId, datasetId));
      const before = await stored();

      await testDb.execute(sql`ALTER TABLE ${pipelineRuns} RENAME TO pipeline_run_away`);
      try {
        const end = await endOf(
          triggerEvalRun(
            postJson(`/api/pipelines/${pipelineId}/eval-runs`, { datasetId }),
            makePipelineParams(pipelineId),
          ),
        );
        expect(end).toBeInstanceOf(Error);
      } finally {
        await testDb.execute(sql`ALTER TABLE pipeline_run_away RENAME TO ${pipelineRuns}`);
      }

      expect(await stored()).toBe(before);
    });

    describe("workflow start", () => {
      function failStarts(times: number) {
        for (let i = 0; i < times; i++) {
          mockWorkflowStart.mockImplementationOnce(() =>
            Promise.reject(new Error("workflow service unavailable")),
          );
        }
      }

      async function read(evalRunId: string) {
        const [evalRun] = await testDb.select().from(evalRuns).where(eq(evalRuns.id, evalRunId));
        const runs = await testDb
          .select()
          .from(pipelineRuns)
          .where(eq(pipelineRuns.evalRunId, evalRunId));
        return { evalRun, runs };
      }

      async function trigger(body: unknown = { datasetId }) {
        const res = await triggerEvalRun(
          postJson(`/api/pipelines/${pipelineId}/eval-runs`, body),
          makePipelineParams(pipelineId),
        );
        expect(res.status).toBe(202);
        const { evalRunId } = await res.json();
        return read(evalRunId);
      }

      test("the POST starts one starter workflow and leaves the items queued", async () => {
        mockWorkflowStart.mockClear();
        const { evalRun, runs } = await trigger();

        expect(mockWorkflowStart).toHaveBeenCalledTimes(1);
        expect(mockWorkflowStart.mock.calls[0]).toEqual([
          startEvalRunWorkflow,
          [evalRun.id],
        ] as never);
        for (const run of runs) {
          expect(run.status).toBe("pending");
          expect(run.workflowRunId).toBeNull();
        }
        expect(evalRun.status).toBe("running");
        expect(evalRun.startedAt).toBeInstanceOf(Date);
      });

      test("when the starter can't start, every item and the eval run fail", async () => {
        failStarts(1);
        const { evalRun, runs } = await trigger();

        expect(runs.map((r) => r.status)).toEqual(["failed", "failed", "failed"]);
        for (const run of runs) expect(run.completedAt).toBeInstanceOf(Date);
        expect(evalRun.status).toBe("failed");
        expect(evalRun.failedItems).toBe(3);
        expect(evalRun.completedAt).toBeInstanceOf(Date);
      });

      test("the starter starts every queued item and records its workflow", async () => {
        const { evalRun } = await trigger();
        mockWorkflowStart.mockClear();

        await startEvalRunWorkflow(evalRun.id);

        expect(mockWorkflowStart).toHaveBeenCalledTimes(3);
        for (const call of mockWorkflowStart.mock.calls as unknown[][]) {
          expect(call[0]).toBe(runPipelineWorkflow);
        }
        const after = await read(evalRun.id);
        for (const run of after.runs) expect(run.workflowRunId).toMatch(/^wf-/);
        expect(after.evalRun.status).toBe("running");
      });

      test("a run whose workflow fails to start is failed with completedAt", async () => {
        const { evalRun } = await trigger();
        failStarts(1);

        await startEvalRunWorkflow(evalRun.id);

        const { evalRun: after, runs } = await read(evalRun.id);
        const failed = runs.filter((r) => r.status === "failed");
        expect(failed).toHaveLength(1);
        expect(failed[0].completedAt).toBeInstanceOf(Date);
        expect(runs.filter((r) => r.workflowRunId)).toHaveLength(2);
        expect(after).toMatchObject({
          status: "running",
          failedItems: 1,
          completedAt: null,
        });
      });

      test("the starter skips an item cancelled before it was reached", async () => {
        const { evalRun, runs } = await trigger();
        await testDb
          .update(pipelineRuns)
          .set({ status: "cancelled", completedAt: new Date() })
          .where(eq(pipelineRuns.id, runs[0].id));
        mockWorkflowStart.mockClear();

        await startEvalRunWorkflow(evalRun.id);

        expect(mockWorkflowStart).toHaveBeenCalledTimes(2);
        const [cancelled] = await testDb
          .select()
          .from(pipelineRuns)
          .where(eq(pipelineRuns.id, runs[0].id));
        expect(cancelled.workflowRunId).toBeNull();
      });

      test("the starter skips items cancelled while it starts others", async () => {
        const ITEMS = 25;
        const dRes = await createDataset(
          postJson("/api/datasets", {
            name: "Cancelled half way",
            schema: { prompt: "", expected: "" },
            items: Array.from({ length: ITEMS }, () => ({ prompt: "p", expected: "e" })),
          }),
        );
        const { evalRun } = await trigger({ datasetId: (await dRes.json()).id });
        mockWorkflowStart.mockClear();
        mockWorkflowStart.mockImplementationOnce(async () => {
          await testDb
            .update(pipelineRuns)
            .set({ status: "cancelled" })
            .where(eq(pipelineRuns.evalRunId, evalRun.id));
          return { runId: "wf-first" };
        });

        await startEvalRunWorkflow(evalRun.id);

        // The ten that were being started together, and none of the other 15.
        expect(mockWorkflowStart).toHaveBeenCalledTimes(10);
      });

      test("an item that finishes while later items start is counted", async () => {
        const { evalRun } = await trigger();
        mockWorkflowStart.mockImplementationOnce(async (...args: unknown[]) => {
          const [runId] = args[1] as [string];
          await testDb
            .update(pipelineRuns)
            .set({ status: "completed", completedAt: new Date() })
            .where(eq(pipelineRuns.id, runId));
          return { runId: `wf-${runId}` };
        });

        await startEvalRunWorkflow(evalRun.id);

        const { evalRun: after } = await read(evalRun.id);
        expect(after).toMatchObject({
          status: "running",
          completedItems: 1,
          failedItems: 0,
          completedAt: null,
        });
      });

      test(`a pass takes at most ${ITEMS_PER_PASS} items`, async () => {
        const items = Array.from({ length: ITEMS_PER_PASS + 10 }, (_, i) => ({
          prompt: `p${i}`,
          expected: `e${i}`,
        }));
        const dRes = await createDataset(
          postJson("/api/datasets", {
            name: "Large",
            schema: { prompt: "", expected: "" },
            items,
          }),
        );
        const { id: largeId } = await dRes.json();
        const { evalRun } = await trigger({ datasetId: largeId });

        expect(await startQueuedItems(evalRun.id)).toBe(ITEMS_PER_PASS);
        expect(await startQueuedItems(evalRun.id)).toBe(10);
        expect(await startQueuedItems(evalRun.id)).toBe(0);
      });
    });

    describe("with an x-api-key header", () => {
      afterEach(() => setActiveHeaders(ctx.headers));

      test("202 for a member's API key, using the pipeline's org", async () => {
        const { apiKeyHeaders } = await createApiKeyForUser(ctx.headers);
        setActiveHeaders(apiKeyHeaders);

        const res = await triggerEvalRun(
          postJson(`/api/pipelines/${pipelineId}/eval-runs`, { datasetId }),
          makePipelineParams(pipelineId),
        );
        expect(res.status).toBe(202);
        const { evalRunId } = await res.json();

        setActiveHeaders(ctx.headers);
        const detail = await (
          await getEvalRun(
            new Request("http://localhost"),
            makeEvalRunParams(pipelineId, evalRunId),
          )
        ).json();
        expect(detail.datasetId).toBe(datasetId);
        expect(detail.runs).toHaveLength(3);
      });

      test("403 for a guest's API key", async () => {
        setActiveHeaders(await createGuestApiKeyHeaders(ctx.organizationId));

        const res = await triggerEvalRun(
          postJson(`/api/pipelines/${pipelineId}/eval-runs`, { datasetId }),
          makePipelineParams(pipelineId),
        );
        expect(res.status).toBe(403);
      });

      test("404 for the API key of a user outside the pipeline's org", async () => {
        const outsider = await createAuthenticatedUser();
        const { apiKeyHeaders } = await createApiKeyForUser(outsider.headers);
        setActiveHeaders(apiKeyHeaders);

        const res = await triggerEvalRun(
          postJson(`/api/pipelines/${pipelineId}/eval-runs`, { datasetId }),
          makePipelineParams(pipelineId),
        );
        expect(res.status).toBe(404);
      });
    });
  });

  describe("the pipeline of an eval run", () => {
    const captures = {
      nodes: [
        {
          id: "capture",
          type: "metric_capture",
          label: "Capture",
          slug: "capture",
          config: {},
          positionX: 0,
          positionY: 0,
        },
      ],
      edges: [],
    };

    /** An eval run with two finished runs, and where it keeps its pipeline. */
    async function seedFinished(graphs: { ofEvalRun?: object; ofEachRun?: object }) {
      const ids = { pipelineId: crypto.randomUUID(), evalRunId: crypto.randomUUID() };
      await testDb.insert(pipelines).values({
        id: ids.pipelineId,
        name: "Finished",
        slug: ids.pipelineId,
        organizationId: ctx.organizationId,
        createdBy: ctx.userId,
      });
      await testDb.insert(evalRuns).values({
        id: ids.evalRunId,
        pipelineId: ids.pipelineId,
        datasetId,
        status: "completed",
        totalItems: 2,
        completedItems: 2,
        graphSnapshot: graphs.ofEvalRun as typeof captures,
      });
      const runs = await testDb
        .insert(pipelineRuns)
        .values(
          [1, 2].map(() => ({
            pipelineId: ids.pipelineId,
            evalRunId: ids.evalRunId,
            status: "completed" as const,
            graphSnapshot: graphs.ofEachRun as typeof captures,
          })),
        )
        .returning({ id: pipelineRuns.id });
      await testDb.insert(stepResults).values(
        runs.map(({ id }, i) => ({
          runId: id,
          nodeId: "capture",
          status: "completed" as const,
          output: { metrics: { score: i + 1 } },
        })),
      );
      return { ...ids, runIds: runs.map(({ id }) => id) };
    }

    test("is stored once, and not with each of its runs", async () => {
      const res = await triggerEvalRun(
        postJson(`/api/pipelines/${pipelineId}/eval-runs`, { datasetId }),
        makePipelineParams(pipelineId),
      );
      const { evalRunId } = await res.json();

      const [copies] = await testDb
        .select({ count: count() })
        .from(pipelineRuns)
        .where(and(eq(pipelineRuns.evalRunId, evalRunId), isNotNull(pipelineRuns.graphSnapshot)));
      expect(copies.count).toBe(0);

      const [run] = await testDb
        .select({ id: pipelineRuns.id })
        .from(pipelineRuns)
        .where(eq(pipelineRuns.evalRunId, evalRunId))
        .limit(1);
      const shown = await (
        await getPipelineRun(new Request("http://localhost"), {
          params: Promise.resolve({ id: pipelineId, runId: run.id }),
        })
      ).json();
      expect(shown.graphSnapshot.nodes.map((n: { label: string }) => n.label).sort()).toEqual([
        "Fetch",
        "Map",
      ]);
      expect(shown).not.toHaveProperty("evalRun");
    });

    test.each([
      ["with the eval run", { ofEvalRun: captures }],
      ["with each run, as older eval runs have it", { ofEachRun: captures }],
    ])("is found when it is stored %s", async (_where, graphs) => {
      const seeded = await seedFinished(graphs);

      const shown = await (
        await getPipelineRun(new Request("http://localhost"), {
          params: Promise.resolve({ id: seeded.pipelineId, runId: seeded.runIds[0] }),
        })
      ).json();
      expect(shown.graphSnapshot).toEqual(captures);

      const ofEvalRun = await (
        await getEvalRunMetrics(
          new Request("http://localhost"),
          makeEvalRunParams(seeded.pipelineId, seeded.evalRunId),
        )
      ).json();
      expect(ofEvalRun.aggregate).toEqual({ score: 1.5 });

      const ofPipeline = await (
        await getRunMetrics(
          new Request("http://localhost/metrics?scope=all"),
          makePipelineParams(seeded.pipelineId),
        )
      ).json();
      expect(
        ofPipeline.runs.map((r: { metrics: { score: number } }) => r.metrics.score).sort(),
      ).toEqual([1, 2]);
    });

    test("is not sent along with lists of eval runs, nor with one of them", async () => {
      const seeded = await seedFinished({ ofEvalRun: captures });

      const list = await (
        await listEvalRuns(new Request("http://localhost"), makePipelineParams(seeded.pipelineId))
      ).json();
      expect(list.data).toHaveLength(1);
      expect(list.data[0]).not.toHaveProperty("graphSnapshot");

      const detail = await (
        await getEvalRun(
          new Request("http://localhost"),
          makeEvalRunParams(seeded.pipelineId, seeded.evalRunId),
        )
      ).json();
      expect(detail.runs).toHaveLength(2);
      expect(detail).not.toHaveProperty("graphSnapshot");
    });
  });

  describe("GET /api/pipelines/:id/eval-runs", () => {
    test("200 lists eval runs", async () => {
      const res = await listEvalRuns(
        new Request("http://localhost"),
        makePipelineParams(pipelineId),
      );
      expect(res.status).toBe(200);
      const { data, totalCount } = await res.json();
      expect(data.length).toBeGreaterThanOrEqual(1);
      expect(totalCount).toBeGreaterThanOrEqual(1);
      expect(data[0].totalItems).toBeDefined();
      expect(data[0].datasetId).toBe(datasetId);
    });
  });

  describe("GET /api/pipelines/:id/eval-runs/:evalRunId", () => {
    test("a started eval run whose items are all still queued is running", async () => {
      const trigRes = await triggerEvalRun(
        postJson(`/api/pipelines/${pipelineId}/eval-runs`, { datasetId }),
        makePipelineParams(pipelineId),
      );
      const { evalRunId } = await trigRes.json();

      const res = await getEvalRun(
        new Request("http://localhost"),
        makeEvalRunParams(pipelineId, evalRunId),
      );
      const detail = await res.json();
      expect(detail.runs.map((r: { status: string }) => r.status)).toEqual([
        "pending",
        "pending",
        "pending",
      ]);
      expect(detail).toMatchObject({
        status: "running",
        completedItems: 0,
        failedItems: 0,
        completedAt: null,
      });

      const [saved] = await testDb.select().from(evalRuns).where(eq(evalRuns.id, evalRunId));
      expect(saved.status).toBe("running");
    });

    test("returns status, counters and completedAt saved from all its runs", async () => {
      const trigRes = await triggerEvalRun(
        postJson(`/api/pipelines/${pipelineId}/eval-runs`, { datasetId }),
        makePipelineParams(pipelineId),
      );
      const { evalRunId } = await trigRes.json();
      // Finish the runs behind the eval run's back, as a lost update would.
      await testDb
        .update(pipelineRuns)
        .set({ status: "completed", completedAt: new Date() })
        .where(eq(pipelineRuns.evalRunId, evalRunId));

      const res = await getEvalRun(
        new Request("http://localhost"),
        makeEvalRunParams(pipelineId, evalRunId),
      );
      const detail = await res.json();
      expect(detail).toMatchObject({ status: "completed", completedItems: 3 });
      expect(detail.completedAt).not.toBeNull();

      const [saved] = await testDb.select().from(evalRuns).where(eq(evalRuns.id, evalRunId));
      expect(saved.status).toBe("completed");
      expect(new Date(detail.completedAt)).toEqual(saved.completedAt!);
    });

    test("404 on nonexistent eval run", async () => {
      const res = await getEvalRun(
        new Request("http://localhost"),
        makeEvalRunParams(pipelineId, "nonexistent"),
      );
      expect(res.status).toBe(404);
    });
  });

  describe("GET /api/pipelines/:id/eval-runs/:evalRunId/metrics", () => {
    test("200 returns metrics with aggregate", async () => {
      // Trigger a fresh eval run to get its ID
      const trigRes = await triggerEvalRun(
        postJson(`/api/pipelines/${pipelineId}/eval-runs`, { datasetId }),
        makePipelineParams(pipelineId),
      );
      const { evalRunId } = await trigRes.json();

      const res = await getEvalRunMetrics(
        new Request("http://localhost"),
        makeEvalRunParams(pipelineId, evalRunId),
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.runs).toBeDefined();
      expect(data.aggregate).toBeDefined();
    });

    test("404 on nonexistent eval run", async () => {
      const res = await getEvalRunMetrics(
        new Request("http://localhost"),
        makeEvalRunParams(pipelineId, "nonexistent"),
      );
      expect(res.status).toBe(404);
    });
  });
});
