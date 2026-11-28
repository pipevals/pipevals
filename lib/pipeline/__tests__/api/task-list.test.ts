import { describe, expect, test, beforeAll } from "bun:test";
import {
  setupMocks,
  setActiveHeaders,
  createAuthenticatedUser,
  type TestContext,
} from "./setup";

const { db: testDb } = await setupMocks();

const { GET: listTasks } = await import("@/app/api/pipelines/[id]/tasks/route");
const { pipelines, pipelineRuns, tasks } =
  await import("@/lib/db/pipeline-schema");

type TaskStatus = (typeof tasks.$inferInsert)["status"];

let ctx: TestContext;
let pipelineId: string;

async function fetchStatuses(query = ""): Promise<string[]> {
  const res = await listTasks(new Request(`http://localhost/tasks${query}`), {
    params: Promise.resolve({ id: pipelineId }),
  });
  expect(res.status).toBe(200);
  const { data, totalCount } = await res.json();
  expect(totalCount).toBe(data.length);
  return data.map((t: { status: string }) => t.status).sort();
}

describe("GET /api/pipelines/:id/tasks status filter", () => {
  beforeAll(async () => {
    ctx = await createAuthenticatedUser();
    setActiveHeaders(ctx.headers);

    pipelineId = crypto.randomUUID();
    await testDb.insert(pipelines).values({
      id: pipelineId,
      name: `tasks-${pipelineId.slice(0, 8)}`,
      slug: `tasks-${pipelineId.slice(0, 8)}`,
      organizationId: ctx.organizationId,
      createdBy: ctx.userId,
    });
    const runId = crypto.randomUUID();
    await testDb.insert(pipelineRuns).values({
      id: runId,
      pipelineId,
      status: "cancelled",
      graphSnapshot: { nodes: [], edges: [] },
    });

    const statuses: TaskStatus[] = ["pending", "completed", "cancelled"];
    for (const [i, status] of statuses.entries()) {
      await testDb.insert(tasks).values({
        pipelineId,
        runId,
        nodeId: "review",
        hookToken: `review:${runId}:review:${i}`,
        status,
        rubric: [],
        displayData: {},
        reviewerIndex: i,
      });
    }
  });

  test("returns every task without a filter", async () => {
    expect(await fetchStatuses()).toEqual([
      "cancelled",
      "completed",
      "pending",
    ]);
  });

  test.each(["pending", "completed", "cancelled"])(
    "?status=%s returns only those tasks",
    async (status) => {
      expect(await fetchStatuses(`?status=${status}`)).toEqual([status]);
    },
  );

  test("ignores an unknown status", async () => {
    expect(await fetchStatuses("?status=archived")).toEqual([
      "cancelled",
      "completed",
      "pending",
    ]);
  });
});
