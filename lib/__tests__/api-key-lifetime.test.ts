import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { apikey } from "@/lib/db/schema";
import { setupAppAuth, type TestDb } from "@/lib/pipeline/__tests__/api/setup";

const DAY = 24 * 60 * 60 * 1000;

let app: TestDb;
let headers: Headers;

beforeAll(async () => {
  app = await setupAppAuth("http://localhost:3000");
  const { auth, test: make } = app;
  const { id: userId } = await make.saveUser(make.createUser({}));
  const org = await make.saveOrganization!(make.createOrganization!({ name: "Demo" }));
  const organizationId = org.id as string;
  await make.addMember!({ userId, organizationId, role: "member" });
  ({ headers } = await make.login({ userId }));
  await auth.api.setActiveOrganization({ headers, body: { organizationId } });
});

const createKey = async () => {
  const { id } = await app.auth.api.createApiKey({ headers, body: { name: "CI" } });
  return id;
};

async function daysLeft(id: string): Promise<number> {
  const key = await app.db.query.apikey.findFirst({ where: eq(apikey.id, id) });
  return (key!.expiresAt!.getTime() - Date.now()) / DAY;
}

describe("an API key", () => {
  test("ends 90 days after it was made", async () => {
    expect(await daysLeft(await createKey())).toBeCloseTo(90, 2);
  });
});

describe("migration 0009", () => {
  const migration = readFileSync(
    join(import.meta.dir, "../../drizzle/0009_api-key-lifetime.sql"),
    "utf-8",
  );

  test.each([
    ["a key that was to last 246 years gets 90 days from now", 90_000, 200, 90],
    ["a key that ended long ago stays ended", 90, 200, -110],
    ["a key keeps the longest lifetime that anybody may ask for", 365, 10, 355],
  ])("%s", async (_what, lifetime, age, left) => {
    const id = await createKey();
    const createdAt = new Date(Date.now() - age * DAY);
    const expiresAt = new Date(createdAt.getTime() + lifetime * DAY);
    await app.db.update(apikey).set({ createdAt, expiresAt }).where(eq(apikey.id, id));

    await app.pg.exec(migration);
    expect(await daysLeft(id)).toBeCloseTo(left, 2);
  });
});
