/**
 * What goes by itself every night: the real route, with the message that the
 * schedule sends. Only the queue's own service, which takes the answer, is a
 * stand-in.
 */
import { afterAll, afterEach, beforeAll, beforeEach, expect, spyOn, test } from "bun:test";
import { eq } from "drizzle-orm";
import { account, session } from "@/lib/db/schema";
import { createAuthenticatedUser, setupMocks, type TestContext } from "./setup";

const mocks = await setupMocks();
const { POST } = await import("@/app/api/queues/housekeeping/route");

const DAY = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(Date.now() + days * DAY);

let person: TestContext;
beforeAll(async () => {
  person = await createAuthenticatedUser();
});

/** What the route told the queue: the message is done, or when it is to come again. */
let answers: unknown[];
const fetched = spyOn(globalThis, "fetch");
const ENV = process.env as Record<string, string | undefined>;
const { NODE_ENV, VERCEL_OIDC_TOKEN } = ENV;

beforeEach(() => {
  answers = [];
  // Outside Vercel, the queue's library answers only in development, and with a token.
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  ENV.NODE_ENV = "development";
  ENV.VERCEL_OIDC_TOKEN = `${part({ alg: "none" })}.${part({ exp: 9_999_999_999 })}.x`;
  fetched.mockImplementation((async (_url: string, init: RequestInit) => {
    answers.push(init.method === "DELETE" ? "done" : JSON.parse(String(init.body)));
    return new Response(null, { status: 204 });
  }) as unknown as typeof fetch);
});
afterEach(() => {
  for (const [name, was] of Object.entries({ NODE_ENV, VERCEL_OIDC_TOKEN })) {
    if (was === undefined) delete ENV[name];
    else ENV[name] = was;
  }
});
afterAll(() => fetched.mockRestore());

/** The scheduler's message, as the queue delivers it for the nth time. */
const night = (delivery = 1) =>
  POST(
    new Request("https://placeholder.example/api/queues/housekeeping", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "ce-type": "com.vercel.queue.v2beta",
        "ce-vqsqueuename": "housekeeping",
        "ce-vqsconsumergroup": "placeholder-group",
        "ce-vqsmessageid": "placeholder-message",
        "ce-vqsreceipthandle": "placeholder-receipt",
        "ce-vqsdeliverycount": String(delivery),
        "ce-vqsregion": "iad1",
      },
      body: JSON.stringify({ name: "housekeeping", source: "static" }),
    }),
  );

test("a sign-in goes 30 days after it ended, and one that is in use stays", async () => {
  const signIn = (token: string, expiresAt: Date) => ({
    id: token,
    token,
    expiresAt,
    createdAt: inDays(-60),
    updatedAt: inDays(-60),
    userId: person.userId,
    ipAddress: "203.0.113.7",
    userAgent: "Mozilla/5.0",
  });
  const theirs = eq(session.userId, person.userId);
  await mocks.db.delete(session).where(theirs);
  await mocks.db
    .insert(session)
    .values([
      signIn("ended 31 days ago", inDays(-31)),
      signIn("ended 29 days ago", inDays(-29)),
      signIn("in use", inDays(1)),
    ]);

  expect((await night()).status).toBe(200);
  expect(answers).toEqual(["done"]);
  const left = await mocks.db.select({ token: session.token }).from(session).where(theirs);
  expect(left.map(({ token }) => token).sort()).toEqual(["ended 29 days ago", "in use"]);
});

test("the keys that earlier sign-ins left are emptied, and the account stays", async () => {
  const at = new Date("2026-06-01T12:00:00Z");
  const row = (id: string, keys: Partial<typeof account.$inferInsert>) => ({
    id,
    accountId: id,
    providerId: "github",
    userId: person.userId,
    scope: "read:user,user:email",
    createdAt: at,
    updatedAt: at,
    ...keys,
  });
  await mocks.db.insert(account).values([
    row("one key", { accessToken: "gho_placeholder" }),
    row("every key", {
      accessToken: "gho_placeholder",
      refreshToken: "ghr_placeholder",
      idToken: "placeholder",
      accessTokenExpiresAt: at,
      refreshTokenExpiresAt: at,
    }),
    row("none", { password: "a-hash" }),
  ]);

  await night();
  const theirs = eq(account.userId, person.userId);
  const left = await mocks.db.select().from(account).where(theirs).orderBy(account.id);
  const kept = { userId: person.userId, scope: "read:user,user:email", createdAt: at };
  const none = {
    accessToken: null,
    refreshToken: null,
    idToken: null,
    accessTokenExpiresAt: null,
    refreshTokenExpiresAt: null,
  };
  expect(left).toMatchObject([
    { id: "every key", ...kept, ...none },
    { id: "none", ...kept, ...none, password: "a-hash", updatedAt: at },
    { id: "one key", ...kept, ...none },
  ]);
});

test("a night that fails says so and is tried again, and after five times it waits for the next", async () => {
  const said = spyOn(console, "error").mockImplementation(() => {});
  const away = spyOn(mocks.db, "delete").mockImplementation(() => {
    throw new Error("no database");
  });
  try {
    await night();
    expect(answers).toEqual([{ visibilityTimeoutSeconds: 600 }]);
    expect(said).toHaveBeenCalledWith("[housekeeping] failed:", new Error("no database"));
    await night(5);
    expect(answers.at(-1)).toBe("done");
  } finally {
    away.mockRestore();
    said.mockRestore();
  }
});
