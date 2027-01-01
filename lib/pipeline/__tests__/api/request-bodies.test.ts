import { beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { setupMocks, setActiveHeaders, createAuthenticatedUser, type TestContext } from "./setup";

const { db } = await setupMocks();

const { POST: createDataset } = await import("@/app/api/datasets/route");
const { PUT: updateDataset } = await import("@/app/api/datasets/[id]/route");
const { POST: addItems } = await import("@/app/api/datasets/[id]/items/route");
const { POST: createPipeline } = await import("@/app/api/pipelines/route");
const { PUT: savePipeline } = await import("@/app/api/pipelines/[id]/route");
const { POST: startRun } = await import("@/app/api/pipelines/[id]/runs/route");
const { POST: createTemplate } = await import("@/app/api/templates/route");
const { POST: submitReview } = await import("@/app/api/tasks/[id]/submit/route");
const { datasetItems, datasets, pipelineNodes, pipelineRuns, pipelineTemplates, pipelines, tasks } =
  await import("@/lib/db/pipeline-schema");

const TOO_DEEP = { error: "JSON may be nested at most 100 levels deep" };

let ctx: TestContext;

/** The text of arrays inside each other. */
const nested = (levels: number) => "[".repeat(levels) + "]".repeat(levels);

const send = (body: string) => new Request("http://localhost/", { method: "POST", body });
const of = (id: string) => ({ params: Promise.resolve({ id }) });

async function newDataset() {
  const [{ id }] = await db
    .insert(datasets)
    .values({
      name: "Questions",
      schema: { a: "" },
      organizationId: ctx.organizationId,
      createdBy: ctx.userId,
    })
    .returning({ id: datasets.id });
  return id;
}

async function newPipeline() {
  const [{ id }] = await db
    .insert(pipelines)
    .values({
      name: "Judge",
      slug: `judge-${crypto.randomUUID()}`,
      organizationId: ctx.organizationId,
      createdBy: ctx.userId,
    })
    .returning({ id: pipelines.id });
  await db
    .insert(pipelineNodes)
    .values({ id: crypto.randomUUID(), pipelineId: id, type: "transform", config: {} });
  return id;
}

async function newTask() {
  const pipelineId = await newPipeline();
  const [{ id: runId }] = await db
    .insert(pipelineRuns)
    .values({ pipelineId, status: "awaiting_review", graphSnapshot: { nodes: [], edges: [] } })
    .returning({ id: pipelineRuns.id });
  const [{ id }] = await db
    .insert(tasks)
    .values({
      pipelineId,
      runId,
      nodeId: "review",
      hookToken: `review:${runId}:review:0`,
      rubric: [{ name: "notes", type: "text" }],
      displayData: {},
      reviewerIndex: 0,
    })
    .returning({ id: tasks.id });
  return id;
}

beforeAll(async () => {
  ctx = await createAuthenticatedUser();
  setActiveHeaders(ctx.headers);
});

/** Sends a body with this many levels, and tells how many rows it has changed. */
type Attempt = (levels: number) => Promise<{ response: Response; stored: number }>;

const attempts: [string, Attempt][] = [
  [
    "an item of a dataset",
    async (levels) => {
      const id = await newDataset();
      const response = await addItems(send(`[{"a":${nested(levels - 2)}}]`), of(id));
      return {
        response,
        stored: await db.$count(datasetItems, eq(datasetItems.datasetId, id)),
      };
    },
  ],
  [
    "the first items of a new dataset",
    async (levels) => {
      const name = `Deep ${crypto.randomUUID()}`;
      const response = await createDataset(
        send(`{"name":"${name}","schema":{"a":""},"items":[{"a":${nested(levels - 3)}}]}`),
      );
      return { response, stored: await db.$count(datasets, eq(datasets.name, name)) };
    },
  ],
  [
    "a run's trigger",
    async (levels) => {
      const id = await newPipeline();
      const response = await startRun(send(`{"a":${nested(levels - 1)}}`), of(id));
      return {
        response,
        stored: await db.$count(pipelineRuns, eq(pipelineRuns.pipelineId, id)),
      };
    },
  ],
  [
    "a step's settings",
    async (levels) => {
      const id = await newPipeline();
      const body = `{"nodes":[{"id":"${crypto.randomUUID()}","type":"transform","position":{"x":0,"y":0},"data":{"label":"Deep","config":{"a":${nested(levels - 5)}}}}],"edges":[]}`;
      const response = await savePipeline(send(body), of(id));
      const [node] = await db.select().from(pipelineNodes).where(eq(pipelineNodes.pipelineId, id));
      return { response, stored: node.label === "Deep" ? 1 : 0 };
    },
  ],
  [
    "a template",
    async (levels) => {
      const name = `Deep ${crypto.randomUUID()}`;
      const response = await createTemplate(
        send(
          `{"name":"${name}","graphSnapshot":{"nodes":[],"edges":[]},"triggerSchema":{"a":${nested(levels - 2)}}}`,
        ),
      );
      return {
        response,
        stored: await db.$count(pipelineTemplates, eq(pipelineTemplates.name, name)),
      };
    },
  ],
  [
    "a review",
    async (levels) => {
      const id = await newTask();
      const response = await submitReview(send(`{"notes":"","a":${nested(levels - 1)}}`), of(id));
      const [task] = await db.select().from(tasks).where(eq(tasks.id, id));
      return { response, stored: task.status === "completed" ? 1 : 0 };
    },
  ],
];

describe("JSON in a request", () => {
  for (const [what, attempt] of attempts) {
    test(`${what} may have 100 levels`, async () => {
      const { response, stored } = await attempt(100);
      expect(response.ok).toBe(true);
      expect(stored).toBe(1);
    });

    test(`${what} can't have 101 levels`, async () => {
      const { response, stored } = await attempt(101);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(TOO_DEEP);
      expect(stored).toBe(0);
    });
  }

  test("the levels are those of the deepest value, and not of the last", async () => {
    const id = await newDataset();
    const response = await addItems(send(`[{"a":${nested(99)}},{"a":[1,{"b":2}]}]`), of(id));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(TOO_DEEP);
  });

  test("a wide value isn't a deep one", async () => {
    const id = await newDataset();
    const response = await addItems(send(`[{"a":[${"[],".repeat(50_000)}[]]}]`), of(id));
    expect(response.status).toBe(201);
  });

  test.each(["", "{", "not JSON"])("%p is refused by the routes that need a body", async (body) => {
    const datasetId = await newDataset();
    const pipelineId = await newPipeline();
    const responses = await Promise.all([
      createDataset(send(body)),
      updateDataset(send(body), of(datasetId)),
      addItems(send(body), of(datasetId)),
      createPipeline(send(body)),
      savePipeline(send(body), of(pipelineId)),
      createTemplate(send(body)),
      submitReview(send(body), of(await newTask())),
    ]);
    expect(responses.map((response) => response.status)).toEqual(responses.map(() => 400));
  });

  test("a run without a body starts with an empty trigger", async () => {
    const id = await newPipeline();
    const response = await startRun(new Request("http://localhost/", { method: "POST" }), of(id));
    expect(response.status).toBe(202);
    const [run] = await db.select().from(pipelineRuns).where(eq(pipelineRuns.pipelineId, id));
    expect(run.triggerPayload).toEqual({});
  });

  // Last, because the database in these tests doesn't survive such a value.
  test("a value with 100,000 levels is refused like any other", async () => {
    const response = await addItems(send(`[{"a":${nested(100_000)}}]`), of(await newDataset()));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(TOO_DEEP);
  });
});
