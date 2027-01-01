import { beforeAll, describe, expect, test } from "bun:test";
import { createAuthenticatedUser, setActiveHeaders, setupMocks, type TestContext } from "./setup";

const { db: testDb } = await setupMocks();

const { POST: createTemplate } = await import("@/app/api/templates/route");
const { POST: createPipeline } = await import("@/app/api/pipelines/route");
const { PUT: updatePipeline } = await import("@/app/api/pipelines/[id]/route");
const { pipelineNodes, pipelines, pipelineTemplates } = await import("@/lib/db/pipeline-schema");
const { seedPipelineDefinitions } = await import("@/lib/db/seed-templates");
const { eq } = await import("drizzle-orm");

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createAuthenticatedUser();
  setActiveHeaders(ctx.headers);
});

type Graph = { nodes: Record<string, unknown>[]; edges: Record<string, unknown>[] };

const step = (id: string, settings: Record<string, unknown> = {}) => ({
  id,
  type: "transform",
  label: `Step ${id}`,
  slug: `step_${id}`,
  config: { type: "transform", mapping: { out: "trigger.in" } },
  positionX: 0,
  positionY: 0,
  ...settings,
});
const edge = (from: string, to: string) => ({
  id: `${from}-${to}`,
  sourceNodeId: from,
  sourceHandle: null,
  targetNodeId: to,
  targetHandle: null,
});

const json = (method: string, body: unknown) =>
  new Request("http://localhost/api", { method, body: JSON.stringify(body) });

const saveInEditor = async ({ nodes, edges }: Graph) => {
  const [{ id }] = await testDb
    .insert(pipelines)
    .values({
      name: "Edited",
      slug: crypto.randomUUID(),
      organizationId: ctx.organizationId,
      createdBy: ctx.userId,
    })
    .returning();
  const body = {
    nodes: nodes.map(({ id, type, label, slug, config }) => ({
      id,
      type,
      position: { x: 0, y: 0 },
      data: { label, slug, config },
    })),
    edges: edges.map(({ id, sourceNodeId, targetNodeId }) => ({
      id,
      source: sourceNodeId,
      target: targetNodeId,
    })),
  };
  return updatePipeline(json("PUT", body), { params: Promise.resolve({ id }) });
};

const saveAsTemplate = (graphSnapshot: Graph) =>
  createTemplate(json("POST", { name: crypto.randomUUID(), graphSnapshot, triggerSchema: {} }));

async function makeFromStored(graph: unknown) {
  const [{ id: templateId }] = await testDb
    .insert(pipelineTemplates)
    .values({
      name: "Stored",
      slug: crypto.randomUUID(),
      graphSnapshot: graph as Graph,
      triggerSchema: {},
      organizationId: ctx.organizationId,
    })
    .returning();
  return createPipeline(json("POST", { name: crypto.randomUUID(), templateId }));
}

describe.each<[string, Graph]>([
  ["steps in a circle", { nodes: [step("a"), step("b")], edges: [edge("a", "b"), edge("b", "a")] }],
  ["51 steps", { nodes: Array.from({ length: 51 }, (_, i) => step(`${i}`)), edges: [] }],
  ["an edge to a missing step", { nodes: [step("a")], edges: [edge("a", "b")] }],
  ["a wrong name", { nodes: [step("a", { slug: "Step A" })], edges: [] }],
  ["one name twice", { nodes: [step("a"), step("b", { slug: "step_a" })], edges: [] }],
  ["an unknown kind of step", { nodes: [step("a", { type: "spreadsheet" })], edges: [] }],
  ["a name that isn't a text", { nodes: [step("a", { slug: 5 })], edges: [] }],
  ["settings that are a list", { nodes: [step("a", { config: [1] })], edges: [] }],
])("a pipeline with %s", (_name, graph) => {
  test("isn't saved in the editor", async () => {
    expect((await saveInEditor(graph)).status).toBe(400);
  });

  test("isn't saved as a template", async () => {
    const before = await testDb.$count(pipelineTemplates);
    const res = await saveAsTemplate(graph);
    expect(res.status).toBe(400);
    expect(await res.json()).toHaveProperty("error", expect.any(String));
    expect(await testDb.$count(pipelineTemplates)).toBe(before);
  });

  test("isn't made from a template that is stored already", async () => {
    const before = await testDb.$count(pipelines);
    const res = await makeFromStored(graph);
    expect(res.status).toBe(400);
    expect(await res.json()).toHaveProperty("error", expect.any(String));
    expect(await testDb.$count(pipelines)).toBe(before);
  });
});

test.each([[{}], [[]], [{ nodes: null, edges: [] }], [{ nodes: 5 }]])(
  "a stored template that holds %j makes no pipeline",
  async (graph) => {
    expect((await makeFromStored(graph)).status).toBe(400);
  },
);

describe.each(seedPipelineDefinitions.map((definition) => [definition.name, definition] as const))(
  "the built-in template %s",
  (_name, { nodes, edges }) => {
    const graph = { nodes, edges } as unknown as Graph;

    test("can be used", async () => {
      const res = await makeFromStored(graph);
      expect(res.status).toBe(201);
      const { id } = await res.json();
      const stored = await testDb
        .select()
        .from(pipelineNodes)
        .where(eq(pipelineNodes.pipelineId, id));
      expect(stored.map(({ slug }) => slug).sort()).toEqual(nodes.map(({ slug }) => slug).sort());
      expect(stored.map(({ config }) => config)).toEqual(
        expect.arrayContaining(nodes.map(({ config }) => config)),
      );
    });

    test("can be saved as a template again", async () => {
      const res = await saveAsTemplate(graph);
      expect(res.status).toBe(201);
      expect((await res.json()).graphSnapshot).toEqual(graph);
    });
  },
);

test("a template without names or settings of its steps can be used", async () => {
  const { slug: _slug, label: _label, config: _config, ...bare } = step("a");
  const res = await makeFromStored({ nodes: [bare, step("b", { slug: "" })], edges: [] });
  expect(res.status).toBe(201);
  const stored = await testDb
    .select()
    .from(pipelineNodes)
    .where(eq(pipelineNodes.pipelineId, (await res.json()).id));
  expect(stored.map(({ slug }) => slug)).toEqual([null, null]);
});
