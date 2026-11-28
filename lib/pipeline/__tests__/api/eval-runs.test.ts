import { describe, expect, test, beforeAll, afterEach } from "bun:test";
import {
  setupMocks,
  setActiveHeaders,
  createAuthenticatedUser,
  createGuestInOrg,
  createApiKeyForUser,
  type TestContext,
} from "./setup";
import { eq } from "drizzle-orm";

const { db: testDb, mockWorkflowStart } = await setupMocks();

const { POST: createPipeline } = await import("@/app/api/pipelines/route");
const { PUT: updatePipeline } = await import("@/app/api/pipelines/[id]/route");
const { POST: createDataset } = await import("@/app/api/datasets/route");
const { POST: triggerEvalRun, GET: listEvalRuns } =
  await import("@/app/api/pipelines/[id]/eval-runs/route");
const { GET: getEvalRun } =
  await import("@/app/api/pipelines/[id]/eval-runs/[evalRunId]/route");
const { GET: getEvalRunMetrics } =
  await import("@/app/api/pipelines/[id]/eval-runs/[evalRunId]/metrics/route");
const { evalRuns, pipelineRuns } = await import("@/lib/db/pipeline-schema");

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
        .map((r: any) => r.triggerPayload?.prompt)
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

    describe("workflow start", () => {
      function failStarts(times: number) {
        for (let i = 0; i < times; i++) {
          mockWorkflowStart.mockImplementationOnce(() =>
            Promise.reject(new Error("workflow service unavailable")),
          );
        }
      }

      async function trigger() {
        const res = await triggerEvalRun(
          postJson(`/api/pipelines/${pipelineId}/eval-runs`, { datasetId }),
          makePipelineParams(pipelineId),
        );
        expect(res.status).toBe(202);
        const { evalRunId } = await res.json();
        const [evalRun] = await testDb
          .select()
          .from(evalRuns)
          .where(eq(evalRuns.id, evalRunId));
        const runs = await testDb
          .select()
          .from(pipelineRuns)
          .where(eq(pipelineRuns.evalRunId, evalRunId));
        return { evalRun, runs };
      }

      test("a run whose workflow fails to start is failed with completedAt", async () => {
        failStarts(1);
        const { evalRun, runs } = await trigger();

        const failed = runs.filter((r) => r.status === "failed");
        expect(failed).toHaveLength(1);
        expect(failed[0].completedAt).toBeInstanceOf(Date);
        for (const run of runs.filter((r) => r.status !== "failed")) {
          expect(run.status).toBe("pending");
          expect(run.completedAt).toBeNull();
        }
        expect(evalRun.status).toBe("running");
        expect(evalRun.failedItems).toBe(1);
        expect(evalRun.startedAt).toBeInstanceOf(Date);
        expect(evalRun.completedAt).toBeNull();
      });

      test("an item that finishes while the others start is counted", async () => {
        mockWorkflowStart.mockImplementationOnce(async (...args: unknown[]) => {
          const [runId] = args[1] as [string];
          await testDb
            .update(pipelineRuns)
            .set({ status: "completed", completedAt: new Date() })
            .where(eq(pipelineRuns.id, runId));
          return { runId: `wf-${runId}` };
        });
        const { evalRun } = await trigger();

        expect(evalRun).toMatchObject({
          status: "running",
          completedItems: 1,
          failedItems: 0,
          completedAt: null,
        });
      });

      test("when every start fails the eval run fails with completedAt", async () => {
        failStarts(3);
        const { evalRun, runs } = await trigger();

        expect(runs.map((r) => r.status)).toEqual([
          "failed",
          "failed",
          "failed",
        ]);
        for (const run of runs) expect(run.completedAt).toBeInstanceOf(Date);
        expect(evalRun.status).toBe("failed");
        expect(evalRun.failedItems).toBe(3);
        expect(evalRun.completedAt).toBeInstanceOf(Date);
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
        const guest = await createGuestInOrg(ctx.organizationId);
        const { apiKeyHeaders } = await createApiKeyForUser(guest.headers);
        setActiveHeaders(apiKeyHeaders);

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

      const [saved] = await testDb
        .select()
        .from(evalRuns)
        .where(eq(evalRuns.id, evalRunId));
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

      const [saved] = await testDb
        .select()
        .from(evalRuns)
        .where(eq(evalRuns.id, evalRunId));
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
