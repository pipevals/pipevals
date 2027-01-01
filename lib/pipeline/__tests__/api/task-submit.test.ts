import { beforeAll, describe, expect, spyOn, test } from "bun:test";
import {
  createAuthenticatedUser,
  createMemberInOrg,
  setActiveHeaders,
  setupMocks,
  type TestContext,
} from "./setup";
import { eq } from "drizzle-orm";

const { db: testDb, mockResumeHook } = await setupMocks();

const { POST: submitReview } = await import("@/app/api/tasks/[id]/submit/route");
const { GET: getTask } = await import("@/app/api/tasks/[id]/route");
const { pipelines, pipelineRuns, tasks } = await import("@/lib/db/pipeline-schema");

let ctx: TestContext;

async function seedTask(opts: { status?: "pending" | "completed" | "cancelled" } = {}) {
  const pipelineId = crypto.randomUUID();
  await testDb.insert(pipelines).values({
    id: pipelineId,
    name: "Test Pipeline",
    slug: `test-${pipelineId.slice(0, 8)}`,
    organizationId: ctx.organizationId,
    createdBy: ctx.userId,
  });

  const runId = crypto.randomUUID();
  await testDb.insert(pipelineRuns).values({
    id: runId,
    pipelineId,
    status: "awaiting_review",
    graphSnapshot: { nodes: [], edges: [] },
  });

  const taskId = crypto.randomUUID();
  await testDb.insert(tasks).values({
    id: taskId,
    pipelineId,
    runId,
    nodeId: "node-review-1",
    hookToken: `review:${runId}:node-review-1:0`,
    status: opts.status ?? "pending",
    rubric: [
      { name: "accuracy", type: "rating", min: 1, max: 5 },
      { name: "notes", type: "text" },
    ],
    displayData: { "AI Response": "Test output" },
    reviewerIndex: 0,
  });

  return { pipelineId, runId, taskId };
}

function submitParams(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe("POST /api/tasks/:id/submit", () => {
  beforeAll(async () => {
    ctx = await createAuthenticatedUser();
    setActiveHeaders(ctx.headers);
  });

  test("200 on valid submission", async () => {
    const { taskId } = await seedTask();

    const req = new Request("http://localhost/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accuracy: 4, notes: "Good output" }),
    });

    const res = await submitReview(req, submitParams(taskId));
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.status).toBe("completed");
    expect(data.reviewedBy).toBe(ctx.userId);
    expect(mockResumeHook).toHaveBeenCalled();
  });

  test("a review may have 100,000 characters and no more", async () => {
    const { taskId } = await seedTask();
    const submit = (length: number) =>
      submitReview(
        new Request("http://localhost/submit", {
          method: "POST",
          body: JSON.stringify({ accuracy: 4, notes: "x".repeat(length) }),
        }),
        submitParams(taskId),
      );
    const around = JSON.stringify({ accuracy: 4, notes: "" }).length;

    const long = await submit(100_001 - around);
    expect(long.status).toBe(400);
    expect(await long.json()).toEqual({ error: "A review can have up to 100,000 characters" });

    expect((await submit(100_000 - around)).status).toBe(200);
  });

  test("409 on duplicate submission", async () => {
    const { taskId } = await seedTask({ status: "completed" });

    const req = new Request("http://localhost/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accuracy: 4, notes: "Again" }),
    });

    const res = await submitReview(req, submitParams(taskId));
    expect(res.status).toBe(409);

    const data = await res.json();
    expect(data.error).toContain("already completed");
  });

  test("409 for a task cancelled with its run", async () => {
    const { taskId } = await seedTask({ status: "cancelled" });
    const resumeCalls = mockResumeHook.mock.calls.length;

    const req = new Request("http://localhost/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accuracy: 4, notes: "Too late" }),
    });

    const res = await submitReview(req, submitParams(taskId));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Task was cancelled");
    expect(mockResumeHook.mock.calls.length).toBe(resumeCalls);

    const [task] = await testDb
      .select({ status: tasks.status, response: tasks.response })
      .from(tasks)
      .where(eq(tasks.id, taskId));
    expect(task).toEqual({ status: "cancelled", response: null });
  });

  test("400 on missing required field", async () => {
    const { taskId } = await seedTask();

    const req = new Request("http://localhost/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accuracy: 4 }), // notes missing
    });

    const res = await submitReview(req, submitParams(taskId));
    expect(res.status).toBe(400);

    const data = await res.json();
    expect(data.error).toBe("Validation failed");
    expect(data.details[0].field).toBe("notes");
  });

  test("400 on out-of-range rating", async () => {
    const { taskId } = await seedTask();

    const req = new Request("http://localhost/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accuracy: 10, notes: "Way too high" }),
    });

    const res = await submitReview(req, submitParams(taskId));
    expect(res.status).toBe(400);

    const data = await res.json();
    expect(data.details[0].field).toBe("accuracy");
    expect(data.details[0].message).toContain("between 1 and 5");
  });

  test("404 on nonexistent task", async () => {
    const req = new Request("http://localhost/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accuracy: 4, notes: "x" }),
    });

    const res = await submitReview(req, submitParams(crypto.randomUUID()));
    expect(res.status).toBe(404);
  });
});

const review = { accuracy: 4, notes: "Good output" };

const submit = (taskId: string, body: object = review) =>
  submitReview(
    new Request("http://localhost/submit", { method: "POST", body: JSON.stringify(body) }),
    submitParams(taskId),
  );

async function storedTask(taskId: string) {
  const [task] = await testDb.select().from(tasks).where(eq(tasks.id, taskId));
  return task;
}

test("only what the rubric asks for is stored and passed on", async () => {
  const { taskId } = await seedTask();

  expect((await submit(taskId, { ...review, somethingElse: 99 })).status).toBe(200);

  expect((await storedTask(taskId)).response).toEqual(review);
  expect(mockResumeHook).toHaveBeenLastCalledWith(
    (await storedTask(taskId)).hookToken,
    expect.objectContaining({ scores: review }),
  );
});

describe("a review that doesn't reach its run", () => {
  const openTask = { status: "pending", response: null, reviewedBy: null, completedAt: null };

  /** Nothing of it is stored, and it can be sent again. */
  async function expectStillOpen(res: Response, taskId: string) {
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error:
        "The review couldn't be saved. Try again in a moment. If it keeps failing, cancel the run.",
    });
    expect(await storedTask(taskId)).toMatchObject(openTask);

    expect((await submit(taskId)).status).toBe(200);
    expect(await storedTask(taskId)).toMatchObject({ status: "completed", response: review });
  }

  test("can be sent again", async () => {
    const { taskId } = await seedTask();
    const logged = spyOn(console, "error").mockImplementation(() => {});
    try {
      mockResumeHook.mockImplementationOnce(() => Promise.reject(new Error("service unavailable")));
      await expectStillOpen(await submit(taskId), taskId);
      expect(logged).toHaveBeenCalledTimes(1);
    } finally {
      logged.mockRestore();
    }
  });

  test("is given up after ten seconds", async () => {
    const { taskId } = await seedTask();
    const logged = spyOn(console, "error").mockImplementation(() => {});
    const limits: number[] = [];
    const real = AbortSignal.timeout.bind(AbortSignal);
    const clock = spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      limits.push(ms);
      return real(5);
    });
    try {
      mockResumeHook.mockImplementationOnce(() => new Promise<never>(() => {}));
      const res = await submit(taskId);
      clock.mockRestore();
      expect(limits).toEqual([10_000]);
      await expectStillOpen(res, taskId);
    } finally {
      clock.mockRestore();
      logged.mockRestore();
    }
  });
});

describe("one review per person", () => {
  const refusal =
    "You have already reviewed this step of the run. Another person has to do this one.";
  const as = (headers: Headers) => setActiveHeaders(headers);

  /** A second task beside the one of `taskId`: for the same step, unless `other` says something else. */
  async function seedSibling(taskId: string, other: { nodeId?: string } = {}) {
    const { id: _id, hookToken, ...task } = await storedTask(taskId);
    const [sibling] = await testDb
      .insert(tasks)
      .values({
        ...task,
        hookToken: `${hookToken}:${crypto.randomUUID()}`,
        reviewerIndex: 1,
        ...other,
      })
      .returning();
    return sibling.id;
  }

  const alreadyReviewed = async (taskId: string) =>
    (await (await getTask(new Request("http://localhost"), submitParams(taskId))).json())
      .alreadyReviewed;

  test("for the same step of a run", async () => {
    const { taskId } = await seedTask();
    const second = await seedSibling(taskId);
    expect(await alreadyReviewed(second)).toBe(false);

    expect((await submit(taskId)).status).toBe(200);
    expect(await alreadyReviewed(taskId)).toBe(false);
    expect(await alreadyReviewed(second)).toBe(true);

    const calls = mockResumeHook.mock.calls.length;
    const res = await submit(second);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: refusal });
    expect(mockResumeHook.mock.calls.length).toBe(calls);
    expect((await storedTask(second)).status).toBe("pending");

    const colleague = await createMemberInOrg(ctx.organizationId);
    as(colleague.headers);
    try {
      expect(await alreadyReviewed(second)).toBe(false);
      expect((await submit(second)).status).toBe(200);
      expect((await storedTask(second)).reviewedBy).toBe(colleague.userId);
    } finally {
      as(ctx.headers);
    }
  });

  test("but another for another step of the run, and for another run", async () => {
    const { taskId } = await seedTask();
    const otherStep = await seedSibling(taskId, { nodeId: "node-review-2" });
    const { taskId: otherRun } = await seedTask();

    for (const id of [taskId, otherStep, otherRun]) {
      expect(await alreadyReviewed(id)).toBe(false);
      expect((await submit(id)).status).toBe(200);
    }
  });

  test("also when both are sent at the same time", async () => {
    const { taskId } = await seedTask();
    const second = await seedSibling(taskId);

    const answers = await Promise.all([submit(taskId), submit(second)]);

    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
  });
});
