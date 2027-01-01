import { beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import {
  createAuthenticatedUser,
  createMemberInOrg,
  setActiveHeaders,
  setupMocks,
  type TestContext,
} from "./setup";

const { db: testDb } = await setupMocks();

const { GET: listPipelines, POST: createPipeline } = await import("@/app/api/pipelines/route");
const { GET: listDatasets, POST: createDataset } = await import("@/app/api/datasets/route");
const { GET: listTemplates, POST: createTemplate } = await import("@/app/api/templates/route");
const { GET: getTask } = await import("@/app/api/tasks/[id]/route");
const { user } = await import("@/lib/db/auth-schema");
const { pipelineRuns, tasks } = await import("@/lib/db/pipeline-schema");

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createAuthenticatedUser();
});

const noSteps = { nodes: [], edges: [] };

const request = (body?: unknown) =>
  new Request("http://localhost/api", body ? { method: "POST", body: JSON.stringify(body) } : {});

/** A member leaves something behind, and is then deleted. */
async function afterDeleting(leave: (userId: string) => Promise<string>): Promise<string> {
  const { userId, headers } = await createMemberInOrg(ctx.organizationId);
  setActiveHeaders(headers);
  const id = await leave(userId);
  await testDb.delete(user).where(eq(user.id, userId));
  setActiveHeaders(ctx.headers);
  return id;
}

describe("what somebody who is deleted leaves to their organization", () => {
  test.each([
    {
      what: "a pipeline",
      create: () => createPipeline(request({ name: "Kept" })),
      list: () => listPipelines(),
    },
    {
      what: "a dataset",
      create: () => createDataset(request({ name: "Kept", schema: { prompt: "" } })),
      list: () => listDatasets(request()),
    },
    {
      what: "a template",
      create: () =>
        createTemplate(request({ name: "Kept", graphSnapshot: noSteps, triggerSchema: {} })),
      list: () => listTemplates(),
    },
  ])("$what stays, without their name", async ({ create, list }) => {
    const id = await afterDeleting(async () => {
      const res = await create();
      expect(res.status).toBe(201);
      return (await res.json()).id;
    });

    const body = await (await list()).json();
    expect(body.data ?? body).toContainEqual(expect.objectContaining({ id, name: "Kept" }));
    expect(body.data ?? body).not.toContainEqual(
      expect.objectContaining({ id, createdBy: expect.any(String) }),
    );
  });

  test("a review stays, without their name", async () => {
    const pipeline = await (await createPipeline(request({ name: "Reviewed" }))).json();

    const id = await afterDeleting(async (reviewedBy) => {
      const [run] = await testDb
        .insert(pipelineRuns)
        .values({ pipelineId: pipeline.id, status: "completed", graphSnapshot: noSteps })
        .returning();
      const [task] = await testDb
        .insert(tasks)
        .values({
          pipelineId: pipeline.id,
          runId: run.id,
          nodeId: "review",
          hookToken: crypto.randomUUID(),
          status: "completed",
          rubric: [{ name: "ok", type: "boolean", label: "OK" }],
          displayData: {},
          response: { ok: true },
          reviewedBy,
        })
        .returning();
      return task.id;
    });

    const res = await getTask(request(), { params: Promise.resolve({ id }) });
    expect(await res.json()).toMatchObject({
      status: "completed",
      response: { ok: true },
      reviewedBy: null,
      reviewerName: null,
    });
  });
});
