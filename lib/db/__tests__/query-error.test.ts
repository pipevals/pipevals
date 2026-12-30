import { expect, spyOn, test } from "bun:test";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { makeSignature } from "better-auth/crypto";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "@/lib/db/schema";
import { orgSecrets } from "@/lib/db/secrets-schema";
import { setupTestDb } from "@/lib/pipeline/__tests__/api/setup";

/*
 * A failed query's values stay out of the log, whoever writes the line.
 *
 * Next.js and Better Auth log an error by themselves. The error of drizzle-orm
 * 0.45 holds the query with every value in it, and Postgres repeats a row that
 * it refuses. patches/drizzle-orm@0.45.4.patch leaves both out, as drizzle-orm
 * 1.0 does by itself. An update of drizzle-orm drops the patch without a word,
 * and then these tests fail.
 */

test("a visitor's session token, while the database is away", async () => {
  const away = drizzle(postgres("postgres://nobody@127.0.0.1:1/away"), { schema });
  const auth = betterAuth({
    secret: "test-secret-at-least-32-characters-long",
    baseURL: "http://localhost:3000",
    database: drizzleAdapter(away, { provider: "pg" }),
  });
  const token = "session-token-of-a-visitor";
  const { authCookies, secret } = await auth.$context;
  const signed = encodeURIComponent(`${token}.${await makeSignature(token, secret)}`);
  const headers = new Headers({ cookie: `${authCookies.sessionToken.name}=${signed}` });

  const logged = spyOn(console, "error").mockImplementation(() => {});
  try {
    await auth.api.getSession({ headers }).catch(() => null);
    const log = logged.mock.calls.map((args) => Bun.inspect(args, { depth: 8 })).join("\n");
    expect(log).toContain('from "session"');
    expect(log).toContain("ECONNREFUSED");
    expect(log).not.toContain(token);
  } finally {
    logged.mockRestore();
  }
});

test("a secret, when Postgres refuses the row", async () => {
  const { db } = await setupTestDb();
  // Without an organization, Postgres answers "Failing row contains (…)", with the whole row.
  const refused = await db
    .insert(orgSecrets)
    .values({
      organizationId: null!,
      name: "OPENAI_API_KEY",
      ciphertext: "ciphertext-of-a-secret",
      iv: "iv-of-a-secret",
      keyVersion: "1",
    })
    .then(
      () => null,
      (err: unknown) => err,
    );
  const printed = Bun.inspect(refused, { depth: 8 });
  expect(printed).toContain('insert into "org_secret"');
  expect(printed).toContain("23502");
  expect(printed).not.toContain("of-a-secret");
});
