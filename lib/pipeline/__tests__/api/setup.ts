import { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { organization, admin, testUtils } from "better-auth/plugins";
import type { TestHelpers } from "better-auth/plugins";
import * as schema from "@/lib/db/schema";
import { createAuth } from "@/lib/create-auth";
import { runMigrations } from "@/lib/__tests__/run-migrations";

type DrizzleDb = ReturnType<typeof drizzle<typeof schema>>;

type TestAuth = ReturnType<typeof createAuth>;

export type TestDb = { pg: PGlite; db: DrizzleDb; auth: TestAuth; test: TestHelpers };

/**
 * The app's own sign-in configuration on a new database. `test` writes people,
 * organizations and sessions into that database. The app's configuration has
 * no such helper, so a second one lends it. The app accepts its sessions,
 * because both share a secret.
 */
export async function setupAppAuth(baseURL: string): Promise<TestDb> {
  const pg = new PGlite();
  const db = drizzle({ client: pg, schema });
  await runMigrations(pg);

  const secret = "test-secret-at-least-32-characters-long";
  const auth = createAuth(db, { secret, baseURL, passwords: true });
  const helper = betterAuth({
    secret,
    baseURL,
    database: drizzleAdapter(db, { provider: "pg" }),
    plugins: [organization(), admin(), testUtils()],
  });
  const { test } = (await helper.$context) as { test: TestHelpers };
  return { pg, db, auth, test };
}

// Module-level cache: Bun isolates modules per test file, so each file that
// imports this module gets its own in-memory database. Within a single file,
// repeated calls to setupTestDb() reuse the same instance to avoid redundant
// migration and auth initialization overhead.
let shared: Promise<TestDb> | undefined;

export function setupTestDb(): Promise<TestDb> {
  return (shared ??= setupAppAuth("http://localhost:3000"));
}

export interface TestContext {
  db: ReturnType<typeof drizzle>;
  auth: TestAuth;
  test: TestHelpers;
  userId: string;
  organizationId: string;
  headers: Headers;
}

// ---------------------------------------------------------------------------
// Shared module mocks — call from every API test file instead of doing
// mock.module() directly. Since mock.module is global, the last call wins.
// By centralizing here, all files use the same mutable `activeHeaders` ref
// so auth-test files can set it to empty Headers while crud/runs files set
// it to authenticated headers — without conflicting.
// ---------------------------------------------------------------------------

import { mock } from "bun:test";

/**
 * Shared mutable state for the mock.module("next/headers") callback.
 * Uses an object ref so all closures (across files) see the same value,
 * even when mock.module is re-registered by different test files.
 */
export const headerState = { current: new Headers() };

export function setActiveHeaders(h: Headers) {
  headerState.current = h;
}

/**
 * Registers global mock.module() calls for the API test suite.
 * Safe to call from every test file — all files share the same PGlite
 * instance and the same headerState ref.
 */
export async function setupMocks() {
  const { db: testDb, auth: testAuth } = await setupTestDb();

  mock.module("next/headers", () => ({
    headers: () => Promise.resolve(headerState.current),
    // Better Auth's nextCookies() repeats its cookies here. No test reads them.
    cookies: () => Promise.resolve({ set: () => {} }),
  }));

  mock.module("@/lib/auth", () => ({ auth: testAuth }));
  mock.module("@/lib/db", () => ({ db: testDb }));

  const mockWorkflowStart = mock(() => Promise.resolve({ runId: `wf-${crypto.randomUUID()}` }));
  const mockResumeHook = mock(() => Promise.resolve());
  const mockWorkflowCancel = mock(() => Promise.resolve());
  const mockGetRun = mock((_runId: string) => ({ cancel: mockWorkflowCancel }));
  mock.module("workflow/api", () => ({
    start: mockWorkflowStart,
    resumeHook: mockResumeHook,
    getRun: mockGetRun,
  }));
  mock.module("@/lib/pipeline/walker/workflow", () => ({
    runPipelineWorkflow: () => {},
  }));

  // Mock the AI SDK to prevent ESM resolution failures when other test files
  // in the same Bun process trigger transitive imports of the "ai" package.
  mock.module("ai", () => ({
    generateText: mock(() =>
      Promise.resolve({
        text: "",
        output: {},
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      }),
    ),
    gateway: mock(() => "mock-model"),
    jsonSchema: (s: unknown) => s,
    Output: { object: (spec: unknown) => spec },
  }));

  return {
    db: testDb,
    auth: testAuth,
    mockWorkflowStart,
    mockResumeHook,
    mockGetRun,
    mockWorkflowCancel,
  };
}

/**
 * Creates a test user with an active organization and returns
 * authenticated headers ready for API calls.
 */
export async function createAuthenticatedUser(): Promise<TestContext> {
  const { db, auth, test } = await setupTestDb();

  const user = test.createUser({
    email: `test-${crypto.randomUUID()}@example.com`,
  });
  const savedUser = await test.saveUser(user);

  const org = test.createOrganization!({ name: "Test Org" });
  const savedOrg = await test.saveOrganization!(org);
  const orgId = savedOrg.id as string;

  await test.addMember!({
    userId: savedUser.id,
    organizationId: orgId,
    role: "owner",
  });

  const loginResult = await test.login({ userId: savedUser.id });

  // Set the active organization on this session — mutates the session row in DB,
  // so subsequent getSession calls with the same cookie see the active org.
  await auth.api.setActiveOrganization({
    headers: loginResult.headers,
    body: { organizationId: orgId },
  });

  return {
    db,
    auth,
    test,
    userId: savedUser.id,
    organizationId: orgId,
    headers: loginResult.headers,
  };
}

/**
 * Creates a guest user in the given organization and returns
 * authenticated headers for that guest session.
 */
export function createGuestInOrg(organizationId: string): Promise<{
  userId: string;
  headers: Headers;
}> {
  return createMemberInOrg(organizationId, "guest");
}

/**
 * Creates a user with the given role in the organization and returns
 * authenticated headers for that user's session.
 */
export async function createMemberInOrg(
  organizationId: string,
  role: "owner" | "admin" | "member" | "guest" = "member",
): Promise<{
  userId: string;
  headers: Headers;
}> {
  const { auth, test } = await setupTestDb();

  const user = test.createUser({
    email: `${role}-${crypto.randomUUID()}@example.com`,
  });
  const savedUser = await test.saveUser(user);

  await test.addMember!({
    userId: savedUser.id,
    organizationId,
    role,
  });

  const loginResult = await test.login({ userId: savedUser.id });

  await auth.api.setActiveOrganization({
    headers: loginResult.headers,
    body: { organizationId },
  });

  return {
    userId: savedUser.id,
    headers: loginResult.headers,
  };
}

/**
 * Creates an API key for a user and returns headers with the x-api-key set.
 * Requires the user to have a session (pass their login headers).
 */
export async function createApiKeyForUser(sessionHeaders: Headers): Promise<{
  key: string;
  apiKeyHeaders: Headers;
}> {
  const { auth } = await setupTestDb();

  const result = await auth.api.createApiKey({
    headers: sessionHeaders,
    body: { name: "test-key" },
  });

  const key = result.key as string;
  const apiKeyHeaders = new Headers();
  apiKeyHeaders.set("x-api-key", key);

  return { key, apiKeyHeaders };
}

/**
 * Headers with the API key of a guest. Guests can't make one, so this one made
 * it as a member and became a guest afterwards.
 */
export async function createGuestApiKeyHeaders(organizationId: string): Promise<Headers> {
  const { db } = await setupTestDb();
  const { userId, headers } = await createMemberInOrg(organizationId);
  const { apiKeyHeaders } = await createApiKeyForUser(headers);

  const { member } = schema;
  await db
    .update(member)
    .set({ role: "guest" })
    .where(and(eq(member.userId, userId), eq(member.organizationId, organizationId)));
  return apiKeyHeaders;
}
