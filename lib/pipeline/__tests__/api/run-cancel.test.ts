import { describe, expect, test, beforeAll } from "bun:test";
import { eq } from "drizzle-orm";
import { setupMocks, setActiveHeaders, createAuthenticatedUser, type TestContext } from "./setup";

const { db: testDb, mockGetRun, mockWorkflowCancel, mockResumeHook } = await setupMocks();

const { POST: cancelRun } = await import("@/app/api/pipelines/[id]/runs/[runId]/cancel/route");
const { POST: submitReview } = await import("@/app/api/tasks/[id]/submit/route");
const { datasets, evalRuns, pipelines, pipelineRuns, stepResults, tasks } =
  await import("@/lib/db/pipeline-schema");

type RunStatus = (typeof pipelineRuns.$inferInsert)["status"];
type StepStatus = (typeof stepResults.$inferInsert)["status"];
type TaskStatus = (typeof tasks.$inferInsert)["status"];

const EARLIER = new Date("2026-03-18T10:00:00Z");

let ctx: TestContext;
let pipelineId: string;

async function seedRun(opts: {
  status: RunStatus;
  steps?: { nodeId: string; status: StepStatus }[];
  tasks?: { nodeId: string; status: TaskStatus }[];
  evalRunId?: string;
}) {
  const runId = crypto.randomUUID();
  const workflowRunId = `wf-${runId}`;
  await testDb.insert(pipelineRuns).values({
    id: runId,
    pipelineId,
    status: opts.status,
    graphSnapshot: { nodes: [], edges: [] },
    workflowRunId,
    startedAt: EARLIER,
    evalRunId: opts.evalRunId,
  });

  for (const step of opts.steps ?? []) {
    await testDb.insert(stepResults).values({
      runId,
      nodeId: step.nodeId,
      status: step.status,
      startedAt: EARLIER,
      completedAt: step.status === "completed" ? EARLIER : null,
    });
  }

  const taskIds: string[] = [];
  for (const [i, task] of (opts.tasks ?? []).entries()) {
    const taskId = crypto.randomUUID();
    taskIds.push(taskId);
    await testDb.insert(tasks).values({
      id: taskId,
      pipelineId,
      runId,
      nodeId: task.nodeId,
      hookToken: `review:${runId}:${task.nodeId}:${i}`,
      status: task.status,
      rubric: [{ name: "accuracy", type: "rating", min: 1, max: 5 }],
      displayData: {},
      reviewerIndex: i,
      completedAt: task.status === "completed" ? EARLIER : null,
    });
  }

  return { runId, workflowRunId, taskIds };
}

function cancel(runId: string, id = pipelineId) {
  return cancelRun(new Request("http://localhost", { method: "POST" }), {
    params: Promise.resolve({ id, runId }),
  });
}

async function loadRun(runId: string) {
  const run = await testDb.query.pipelineRuns.findFirst({
    where: eq(pipelineRuns.id, runId),
    with: { stepResults: true, tasks: true },
  });
  if (!run) throw new Error(`run ${runId} not found`);
  const step = (nodeId: string) => run.stepResults.find((s) => s.nodeId === nodeId)!;
  const task = (id: string) => run.tasks.find((t) => t.id === id)!;
  return { run, step, task };
}

describe("POST /api/pipelines/:id/runs/:runId/cancel", () => {
  beforeAll(async () => {
    ctx = await createAuthenticatedUser();
    setActiveHeaders(ctx.headers);

    pipelineId = crypto.randomUUID();
    await testDb.insert(pipelines).values({
      id: pipelineId,
      name: `cancel-${pipelineId.slice(0, 8)}`,
      slug: `cancel-${pipelineId.slice(0, 8)}`,
      organizationId: ctx.organizationId,
      createdBy: ctx.userId,
    });
  });

  test("cancels a running run and fails its running steps", async () => {
    const { runId, workflowRunId } = await seedRun({
      status: "running",
      steps: [
        { nodeId: "fetch", status: "completed" },
        { nodeId: "judge", status: "running" },
      ],
    });

    const res = await cancel(runId);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "cancelled" });
    expect(mockGetRun).toHaveBeenCalledWith(workflowRunId);
    expect(mockWorkflowCancel).toHaveBeenCalled();

    const { run, step } = await loadRun(runId);
    expect(run.status).toBe("cancelled");
    expect(run.completedAt).toBeInstanceOf(Date);
    expect(step("judge").status).toBe("failed");
    expect(step("judge").completedAt).toBeInstanceOf(Date);
    expect(step("fetch").status).toBe("completed");
    expect(step("fetch").completedAt).toEqual(EARLIER);
  });

  test("cancels a run awaiting review, its awaiting steps and pending tasks", async () => {
    const { runId, workflowRunId, taskIds } = await seedRun({
      status: "awaiting_review",
      steps: [
        { nodeId: "generate", status: "completed" },
        { nodeId: "review", status: "awaiting_review" },
      ],
      tasks: [
        { nodeId: "review", status: "completed" },
        { nodeId: "review", status: "pending" },
        { nodeId: "review", status: "pending" },
      ],
    });

    const res = await cancel(runId);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "cancelled" });
    expect(mockGetRun).toHaveBeenCalledWith(workflowRunId);

    const { run, step, task } = await loadRun(runId);
    expect(run.status).toBe("cancelled");
    expect(run.completedAt).toBeInstanceOf(Date);
    expect(step("review").status).toBe("failed");
    expect(step("review").completedAt).toBeInstanceOf(Date);
    expect(step("generate").status).toBe("completed");

    const [reviewed, ...unreviewed] = taskIds;
    expect(task(reviewed).status).toBe("completed");
    expect(task(reviewed).completedAt).toEqual(EARLIER);
    for (const id of unreviewed) {
      expect(task(id).status).toBe("cancelled");
      expect(task(id).completedAt).toBeNull();
    }
  });

  test("a cancelled run's review tasks can no longer be submitted", async () => {
    const { runId, taskIds } = await seedRun({
      status: "awaiting_review",
      steps: [{ nodeId: "review", status: "awaiting_review" }],
      tasks: [{ nodeId: "review", status: "pending" }],
    });
    expect((await cancel(runId)).status).toBe(200);

    const resumeCalls = mockResumeHook.mock.calls.length;
    const res = await submitReview(
      new Request("http://localhost/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accuracy: 4 }),
      }),
      { params: Promise.resolve({ id: taskIds[0] }) },
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Task was cancelled");
    expect(mockResumeHook.mock.calls.length).toBe(resumeCalls);
  });

  test("a workflow cancel error does not stop the cancellation", async () => {
    const { runId } = await seedRun({ status: "pending" });
    mockGetRun.mockImplementationOnce(() => {
      throw new Error("workflow run not found");
    });

    const res = await cancel(runId);
    expect(res.status).toBe(200);
    expect((await loadRun(runId)).run.status).toBe("cancelled");
  });

  test("the run is cancelled before the workflow service is asked", async () => {
    const { runId } = await seedRun({ status: "running" });
    let statusWhenAsked: string | undefined;
    mockWorkflowCancel.mockImplementationOnce(async () => {
      statusWhenAsked = (await loadRun(runId)).run.status;
    });

    expect((await cancel(runId)).status).toBe(200);
    expect(statusWhenAsked).toBe("cancelled");
  });

  for (const status of ["completed", "failed", "cancelled"] as const) {
    test(`409 for a ${status} run, which stays unchanged`, async () => {
      const { runId } = await seedRun({
        status,
        steps: [{ nodeId: "fetch", status: "running" }],
      });

      const res = await cancel(runId);
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "Run is not cancellable" });

      const { run, step } = await loadRun(runId);
      expect(run.status).toBe(status);
      expect(run.completedAt).toBeNull();
      expect(step("fetch").status).toBe("running");
    });
  }

  test("cancelling an eval-run item saves its eval run's status", async () => {
    const [dataset] = await testDb
      .insert(datasets)
      .values({
        name: "Cancel Eval Set",
        schema: {},
        organizationId: ctx.organizationId,
        createdBy: ctx.userId,
      })
      .returning();
    const [evalRun] = await testDb
      .insert(evalRuns)
      .values({
        pipelineId,
        datasetId: dataset.id,
        status: "running",
        totalItems: 2,
        completedItems: 1,
        startedAt: EARLIER,
      })
      .returning();
    await seedRun({ status: "completed", evalRunId: evalRun.id });
    const { runId } = await seedRun({
      status: "awaiting_review",
      evalRunId: evalRun.id,
    });

    expect((await cancel(runId)).status).toBe(200);

    const [saved] = await testDb.select().from(evalRuns).where(eq(evalRuns.id, evalRun.id));
    expect(saved).toMatchObject({
      status: "failed",
      completedItems: 1,
      failedItems: 1,
    });
    expect(saved.completedAt).toBeInstanceOf(Date);
  });

  test("404 for a run of another pipeline", async () => {
    const { runId } = await seedRun({ status: "running" });
    const otherPipelineId = crypto.randomUUID();
    await testDb.insert(pipelines).values({
      id: otherPipelineId,
      name: `other-${otherPipelineId.slice(0, 8)}`,
      slug: `other-${otherPipelineId.slice(0, 8)}`,
      organizationId: ctx.organizationId,
      createdBy: ctx.userId,
    });

    const res = await cancel(runId, otherPipelineId);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Run not found" });
    expect((await loadRun(runId)).run.status).toBe("running");
  });
});
