import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  setupMocks,
  setActiveHeaders,
  createAuthenticatedUser,
  createMemberInOrg,
  type TestContext,
} from "./setup";

process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
const { db } = await setupMocks();

const { GET: listSecrets, POST: createSecret } =
  await import("@/app/api/secrets/route");
const { PUT: updateSecret, DELETE: deleteSecret } =
  await import("@/app/api/secrets/[name]/route");
const { resolveSecrets, SecretNotFoundError } =
  await import("@/lib/secrets/store");
const { orgSecrets } = await import("@/lib/db/secrets-schema");

let owner: TestContext;
let adminHeaders: Headers;
let memberHeaders: Headers;
let guestHeaders: Headers;

function json(method: string, body: unknown) {
  return new Request("http://localhost", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
const params = (name: string) => ({ params: Promise.resolve({ name }) });

beforeAll(async () => {
  owner = await createAuthenticatedUser();
  adminHeaders = (await createMemberInOrg(owner.organizationId, "admin"))
    .headers;
  memberHeaders = (await createMemberInOrg(owner.organizationId, "member"))
    .headers;
  guestHeaders = (await createMemberInOrg(owner.organizationId, "guest"))
    .headers;
});

beforeEach(async () => {
  await db.delete(orgSecrets);
  setActiveHeaders(owner.headers);
});

describe("POST /api/secrets", () => {
  test("stores the value encrypted and never returns it", async () => {
    const res = await createSecret(
      json("POST", { name: "SEARCH_KEY", value: "sk-live-123456" }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual([
      "createdAt",
      "lastUsedAt",
      "name",
      "updatedAt",
    ]);

    const [row] = await db.select().from(orgSecrets);
    expect(row.ciphertext).not.toContain("sk-live");
    expect(JSON.stringify(row)).not.toContain("sk-live-123456");
  });

  test("admins can create secrets", async () => {
    setActiveHeaders(adminHeaders);
    const res = await createSecret(json("POST", { name: "A", value: "x" }));
    expect(res.status).toBe(201);
  });

  test.each([
    ["lowercase", { name: "search_key", value: "x" }],
    ["leading digit", { name: "1KEY", value: "x" }],
    ["empty value", { name: "KEY", value: "" }],
    ["too long", { name: "K".repeat(65), value: "x" }],
    ["too large", { name: "KEY", value: "x".repeat(16 * 1024 + 1) }],
  ])("400 on %s", async (_label, body) => {
    const res = await createSecret(json("POST", body));
    expect(res.status).toBe(400);
  });

  test("409 on a duplicate name", async () => {
    await createSecret(json("POST", { name: "KEY", value: "a" }));
    const res = await createSecret(json("POST", { name: "KEY", value: "b" }));
    expect(res.status).toBe(409);
  });

  test("members and guests can't create secrets", async () => {
    for (const headers of [memberHeaders, guestHeaders]) {
      setActiveHeaders(headers);
      const res = await createSecret(json("POST", { name: "KEY", value: "x" }));
      expect(res.status).toBe(403);
    }
  });

  test("503 and nothing stored when the key isn't configured", async () => {
    const key = process.env.SECRETS_ENCRYPTION_KEY;
    delete process.env.SECRETS_ENCRYPTION_KEY;
    try {
      const res = await createSecret(json("POST", { name: "KEY", value: "x" }));
      expect(res.status).toBe(503);
      expect((await res.json()).error).toBe(
        "Secrets are not configured on this deployment",
      );
      expect(await db.select().from(orgSecrets)).toHaveLength(0);
    } finally {
      process.env.SECRETS_ENCRYPTION_KEY = key;
    }
  });
});

describe("GET /api/secrets", () => {
  test("members list names and times without values", async () => {
    await createSecret(json("POST", { name: "B_KEY", value: "value-b" }));
    await createSecret(json("POST", { name: "A_KEY", value: "value-a" }));

    setActiveHeaders(memberHeaders);
    const res = await listSecrets();
    expect(res.status).toBe(200);
    const { secrets } = await res.json();
    expect(secrets.map((s: { name: string }) => s.name)).toEqual([
      "A_KEY",
      "B_KEY",
    ]);
    expect(JSON.stringify(secrets)).not.toContain("value-");
  });

  test("guests get 403", async () => {
    setActiveHeaders(guestHeaders);
    expect((await listSecrets()).status).toBe(403);
  });

  test("lists only the active organization's secrets", async () => {
    await createSecret(json("POST", { name: "MINE", value: "x" }));
    const other = await createAuthenticatedUser();
    setActiveHeaders(other.headers);
    const { secrets } = await (await listSecrets()).json();
    expect(secrets).toEqual([]);
  });
});

describe("PUT and DELETE /api/secrets/:name", () => {
  test("replaces a value and moves the updated time", async () => {
    const created = await (
      await createSecret(json("POST", { name: "KEY", value: "old-value" }))
    ).json();
    await new Promise((r) => setTimeout(r, 5));

    const res = await updateSecret(
      json("PUT", { value: "new-value" }),
      params("KEY"),
    );
    expect(res.status).toBe(200);
    const updated = await res.json();
    expect(new Date(updated.updatedAt) > new Date(created.updatedAt)).toBe(
      true,
    );
    expect(JSON.stringify(updated)).not.toContain("new-value");

    const resolved = await resolveSecrets(owner.organizationId, ["KEY"]);
    expect(resolved.get("KEY")).toBe("new-value");
  });

  test("404 for an unknown secret", async () => {
    const res = await updateSecret(json("PUT", { value: "x" }), params("NOPE"));
    expect(res.status).toBe(404);
    expect(
      (await deleteSecret(new Request("http://localhost"), params("NOPE")))
        .status,
    ).toBe(404);
  });

  test("deletes a secret", async () => {
    await createSecret(json("POST", { name: "KEY", value: "x" }));
    const res = await deleteSecret(
      new Request("http://localhost"),
      params("KEY"),
    );
    expect(res.status).toBe(204);
    expect(await db.select().from(orgSecrets)).toHaveLength(0);
  });

  test("members can't change or delete secrets", async () => {
    await createSecret(json("POST", { name: "KEY", value: "x" }));
    setActiveHeaders(memberHeaders);
    expect(
      (await updateSecret(json("PUT", { value: "y" }), params("KEY"))).status,
    ).toBe(403);
    expect(
      (await deleteSecret(new Request("http://localhost"), params("KEY")))
        .status,
    ).toBe(403);
  });
});

describe("resolveSecrets", () => {
  test("decrypts and records the last use without changing the updated time", async () => {
    await createSecret(json("POST", { name: "KEY", value: "the-value" }));
    const [before] = await db.select().from(orgSecrets);

    const resolved = await resolveSecrets(owner.organizationId, ["KEY"]);
    expect(resolved.get("KEY")).toBe("the-value");

    const [after] = await db.select().from(orgSecrets);
    expect(after.lastUsedAt).not.toBeNull();
    expect(after.updatedAt).toEqual(before.updatedAt);
  });

  test("an unknown name fails with the spec's message", async () => {
    const promise = resolveSecrets(owner.organizationId, ["MISSING"]);
    await expect(promise).rejects.toBeInstanceOf(SecretNotFoundError);
    await expect(promise).rejects.toThrow(
      "Secret MISSING is not defined in this organization",
    );
  });

  test("another organization's secret isn't found", async () => {
    await createSecret(json("POST", { name: "KEY", value: "x" }));
    const other = await createAuthenticatedUser();
    await expect(
      resolveSecrets(other.organizationId, ["KEY"]),
    ).rejects.toBeInstanceOf(SecretNotFoundError);
  });

  test("a ciphertext copied into another organization doesn't decrypt", async () => {
    await createSecret(json("POST", { name: "KEY", value: "x" }));
    const other = await createAuthenticatedUser();
    const [row] = await db.select().from(orgSecrets);
    await db.insert(orgSecrets).values({
      ...row,
      id: crypto.randomUUID(),
      organizationId: other.organizationId,
    });
    await expect(resolveSecrets(other.organizationId, ["KEY"])).rejects.toThrow(
      "Secret KEY could not be decrypted",
    );
    await db
      .delete(orgSecrets)
      .where(eq(orgSecrets.organizationId, other.organizationId));
  });
});
