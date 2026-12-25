import { beforeAll, describe, expect, test } from "bun:test";
import { datasets, pipelines } from "@/lib/db/pipeline-schema";
import {
  createAuthenticatedUser,
  createMemberInOrg,
  setActiveHeaders,
  setupMocks,
} from "@/lib/pipeline/__tests__/api/setup";

const { db } = await setupMocks();

const datasetPage = await import("@/app/datasets/[id]/page");
const pipelinePage = await import("@/app/pipelines/[id]/page");

const ID = "refunds";
const props = (id: string) => ({ params: Promise.resolve({ id }) });

/** What a page does: "renders", or the digest by which Next knows a redirect or a 404. */
const outcome = (page: Promise<unknown>) =>
  page.then(
    () => "renders",
    (error) => error.digest,
  );

const visitors: Record<string, Headers> = { nobody: new Headers() };

beforeAll(async () => {
  const { userId, organizationId } = await createAuthenticatedUser();
  const row = { id: ID, organizationId, createdBy: userId };
  await db.insert(datasets).values({ ...row, name: "Refund questions", schema: {} });
  await db.insert(pipelines).values({ ...row, name: "Refund answers", slug: "refund-answers" });
  visitors.member = (await createMemberInOrg(organizationId)).headers;
  visitors.outsider = (await createAuthenticatedUser()).headers;
});

describe.each([
  {
    kind: "dataset",
    page: datasetPage,
    name: "Refund questions",
    plain: "Dataset",
    outsider: "NEXT_HTTP_ERROR_FALLBACK;404",
    nobody: "NEXT_REDIRECT;replace;/sign-in;307;",
  },
  {
    kind: "pipeline",
    page: pipelinePage,
    name: "Refund answers",
    plain: "Pipeline",
    outsider: "NEXT_REDIRECT;replace;/pipelines;307;",
    nobody: "NEXT_REDIRECT;replace;/pipelines;307;",
  },
])("the page of a $kind", ({ page, name, plain, outsider, nobody }) => {
  test.each([
    ["member", ID, name],
    ["member", "unknown", plain],
    ["outsider", ID, plain],
    ["nobody", ID, plain],
  ])("title for %s, id %s: %s", async (visitor, id, title) => {
    setActiveHeaders(visitors[visitor]);
    expect(await page.generateMetadata(props(id))).toEqual({ title });
  });

  test.each([
    ["member", ID, "renders"],
    ["member", "unknown", outsider],
    ["outsider", ID, outsider],
    ["nobody", ID, nobody],
  ])("answer to %s, id %s: %s", async (visitor, id, expected) => {
    setActiveHeaders(visitors[visitor]);
    expect(await outcome(page.default(props(id)))).toBe(expected);
  });
});
