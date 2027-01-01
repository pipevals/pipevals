import { beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { member } from "@/lib/db/schema";
import { setupAppAuth, type TestDb } from "@/lib/pipeline/__tests__/api/setup";

const BASE = "http://test.local";

let app: TestDb;
let organizationId: string;

beforeAll(async () => {
  app = await setupAppAuth(BASE);
  const { test: make } = app;
  const org = await make.saveOrganization!(make.createOrganization!({ name: "Demo" }));
  organizationId = org.id as string;
});

/** A member with a key and the organization open, as the settings page leaves them. */
async function memberWithKey() {
  const { auth, test: make } = app;
  const { id: userId } = await make.saveUser(make.createUser({}));
  await make.addMember!({ userId, organizationId, role: "member" });
  const { headers } = await make.login({ userId });
  await auth.api.setActiveOrganization({ headers, body: { organizationId } });
  const { id: keyId } = await auth.api.createApiKey({ headers, body: { name: "CI" } });
  return { userId, headers, keyId };
}

const ask = (route: string, body: object, headers: Headers) =>
  app.auth.handler(
    new Request(`${BASE}/api/auth${route}`, {
      method: "POST",
      headers: {
        cookie: headers.get("cookie")!,
        origin: BASE,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    }),
  );

type Person = Awaited<ReturnType<typeof memberWithKey>>;

describe.each<[who: string, status: number, become: (person: Person) => Promise<unknown>]>([
  ["a member", 200, async () => {}],
  [
    "a member who became a guest",
    403,
    ({ userId }) => app.db.update(member).set({ role: "guest" }).where(eq(member.userId, userId)),
  ],
  [
    "a member who was removed",
    403,
    ({ userId }) => app.db.delete(member).where(eq(member.userId, userId)),
  ],
  [
    "somebody without an open organization",
    403,
    ({ headers }) =>
      app.auth.api.setActiveOrganization({ headers, body: { organizationId: null } }),
  ],
])("%s", (_who, status, become) => {
  let person: Person;

  beforeAll(async () => {
    person = await memberWithKey();
    await become(person);
  });

  const verb = status === 200 ? "may" : "may not";

  test(`${verb} make an API key`, async () => {
    const answer = await ask("/api-key/create", { name: "Another" }, person.headers);
    expect(answer.status).toBe(status);
  });

  test(`${verb} revoke one`, async () => {
    const answer = await ask("/api-key/delete", { keyId: person.keyId }, person.headers);
    expect(answer.status).toBe(status);
  });
});
