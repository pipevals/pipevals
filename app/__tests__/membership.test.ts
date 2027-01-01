import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { member, user } from "@/lib/db/auth-schema";
import { datasets, evalRuns, pipelineRuns, pipelines, tasks } from "@/lib/db/pipeline-schema";
import {
  createAuthenticatedUser,
  createMemberInOrg,
  setActiveHeaders,
  setupMocks,
  type TestContext,
} from "@/lib/pipeline/__tests__/api/setup";

const { auth, db } = await setupMocks();

/** Every route that reads. */
const routes = [
  "api/datasets",
  "api/datasets/[id]",
  "api/models",
  "api/pipelines",
  "api/pipelines/[id]",
  "api/pipelines/[id]/eval-runs",
  "api/pipelines/[id]/eval-runs/[evalRunId]",
  "api/pipelines/[id]/eval-runs/[evalRunId]/metrics",
  "api/pipelines/[id]/runs",
  "api/pipelines/[id]/runs/[runId]",
  "api/pipelines/[id]/runs/metrics",
  "api/pipelines/[id]/tasks",
  "api/secrets",
  "api/tasks/[id]",
  "api/templates",
];

/** Every page or layout for members, and where it sends anyone else. */
const pages = [
  ["datasets/[id]/page", "/sign-in"],
  ["datasets/page", "/sign-in"],
  ["pipelines/[id]/eval-runs/[evalRunId]/page", "/pipelines"],
  ["pipelines/[id]/metrics/page", "/pipelines"],
  ["pipelines/[id]/page", "/pipelines"],
  ["pipelines/[id]/runs/[runId]/page", "/pipelines"],
  ["pipelines/[id]/runs/page", "/pipelines"],
  ["pipelines/[id]/tasks/page", "/pipelines"],
  ["pipelines/page", "/sign-in"],
  ["settings/layout", "/sign-in"],
];

/** Pages for everyone, and the settings pages, which hold no data and sit in the layout above. */
const otherPages = [
  "credits/page",
  "lab/json/page",
  "lab/metrics/page",
  "lab/page",
  "page",
  "settings/api-keys/page",
  "settings/page",
  "settings/secrets/page",
  "sign-in/page",
];

const app = join(import.meta.dir, "..");
const files = (pattern: string) =>
  [...new Bun.Glob(pattern).scanSync(app)].map((file) => file.replace(/\.tsx?$/, "")).sort();

// Loaded before the tests, because the first page can take longer than a test may.
const routeFiles = files("api/**/route.ts");
const modules = Object.fromEntries(
  await Promise.all(
    [...routeFiles, ...pages.map(([page]) => page)].map(
      async (file) => [file, await import(join(app, file))] as const,
    ),
  ),
);

/** The id of each row below: pipeline, dataset, run and so on. */
const ID = crypto.randomUUID();
const props = { params: Promise.resolve({ id: ID, runId: ID, evalRunId: ID }) };

const get = (route: string): Promise<Response> =>
  modules[`${route}/route`].GET(new Request(`http://localhost/${route}`), props);

/** "renders", or the address a page redirects to. */
const open = (page: string): Promise<string> =>
  modules[page].default(props).then(
    () => "renders",
    (error: { digest: string }) => error.digest.split(";")[2],
  );

const originalFetch = globalThis.fetch;
let owner: TestContext;
const visitors: Record<string, Headers> = { nobody: new Headers() };

const switchTo = (organizationId: string | null, headers: Headers) =>
  auth.api.setActiveOrganization({ headers, body: { organizationId } });

async function remove(userId: string) {
  const { headers, organizationId } = owner;
  const [{ id }] = await db
    .select()
    .from(member)
    .where(and(eq(member.userId, userId), eq(member.organizationId, organizationId)));
  await auth.api.removeMember({ headers, body: { memberIdOrEmail: id, organizationId } });
}

beforeAll(async () => {
  // GET /api/models asks the AI gateway for its list.
  globalThis.fetch = mock(async () => Response.json({ data: [] })) as unknown as typeof fetch;

  owner = await createAuthenticatedUser();
  const { userId, organizationId } = owner;
  const row = { id: ID, organizationId, createdBy: userId, name: "Refunds" };
  await db.insert(datasets).values({ ...row, schema: {} });
  await db.insert(pipelines).values({ ...row, slug: ID });
  await db.insert(evalRuns).values({ id: ID, pipelineId: ID, datasetId: ID, totalItems: 1 });
  const graphSnapshot = { nodes: [], edges: [] };
  await db.insert(pipelineRuns).values({ id: ID, pipelineId: ID, evalRunId: ID, graphSnapshot });
  const task = { id: ID, pipelineId: ID, runId: ID, nodeId: "review", hookToken: ID };
  await db.insert(tasks).values({ ...task, rubric: [], displayData: {} });

  visitors["a member"] = (await createMemberInOrg(organizationId)).headers;
  visitors["a guest"] = (await createMemberInOrg(organizationId, "guest")).headers;
  const removed = await createMemberInOrg(organizationId);
  visitors["a removed member"] = removed.headers;
  await remove(removed.userId);
  const banned = await createMemberInOrg(organizationId);
  visitors["a banned member who is still signed in"] = banned.headers;
  await db.update(user).set({ banned: true }).where(eq(user.id, banned.userId));
  const undecided = await createMemberInOrg(organizationId);
  visitors["a member without an active organization"] = undecided.headers;
  await switchTo(null, undecided.headers);
});

afterAll(() => {
  globalThis.fetch = originalFetch;
});

describe.each<[visitor: string, status: number, error?: string]>([
  ["a member", 200],
  ["a guest", 200],
  ["a removed member", 403, "Not a member of this organization"],
  ["a member without an active organization", 403, "No active organization. Set one first."],
  ["a banned member who is still signed in", 401, "Unauthorized"],
  ["nobody", 401, "Unauthorized"],
])("%s", (visitor, status, error) => {
  // Guests may not list the secrets' names, as secrets.test.ts checks.
  const readable = routes.filter((route) => visitor !== "a guest" || route !== "api/secrets");
  test.each(readable)("GET /%s", async (route) => {
    setActiveHeaders(visitors[visitor]);
    const response = await get(route);
    expect(response.status).toBe(status);
    if (error) expect(await response.json()).toEqual({ error });
  });

  test.each(pages)("opens %s", async (page, elsewhere) => {
    setActiveHeaders(visitors[visitor]);
    expect(await open(page)).toBe(error ? elsewhere : "renders");
  });
});

test("a removed member still reads another organization after switching to it", async () => {
  const both = await createAuthenticatedUser();
  await auth.api.addMember({
    body: { userId: both.userId, organizationId: owner.organizationId, role: "member" },
  });
  setActiveHeaders(both.headers);

  await switchTo(owner.organizationId, both.headers);
  expect((await get("api/pipelines/[id]")).status).toBe(200);
  await remove(both.userId);
  expect((await get("api/pipelines/[id]")).status).toBe(403);
  await switchTo(both.organizationId, both.headers);
  expect((await get("api/pipelines/[id]")).status).toBe(404);
  expect(await (await get("api/pipelines")).json()).toEqual([]);
  expect(await open("pipelines/page")).toBe("renders");
});

test("the tables above have every route that reads and every page", () => {
  const reading = routeFiles.filter((file) => "GET" in modules[file]);
  // better-auth answers this one, with checks of its own.
  expect(reading.filter((file) => file !== "api/auth/[...all]/route")).toEqual(
    routes.map((route) => `${route}/route`).sort(),
  );
  const listed = [...pages.map(([page]) => page), ...otherPages];
  expect(files("**/page.tsx")).toEqual(listed.filter((page) => page.endsWith("page")).sort());
});
