import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { eq } from "drizzle-orm";
import { setupAppAuth, type TestDb } from "@/lib/pipeline/__tests__/api/setup";
import { account, session, user } from "@/lib/db/schema";

const BASE = "http://localhost:3000";
// The library lets an address sign in three times in ten seconds, and counts for
// all tests of a run together. So this one comes from an address of its own.
const FROM = { "x-forwarded-for": "203.0.113.50" };

// What GitHub hands over: its key, and a second one that makes new keys.
const TOKENS = {
  token_type: "bearer",
  access_token: "gho_placeholder",
  expires_in: 28_800,
  refresh_token: "ghr_placeholder",
  refresh_token_expires_in: 15_897_600,
  scope: "read:user,user:email",
};
const EMAIL = "octo@example.com";
const ANSWERS: Record<string, unknown> = {
  "https://github.com/login/oauth/access_token": TOKENS,
  "https://api.github.com/user": { id: 583231, login: "octo", name: "Octo", email: EMAIL },
  "https://api.github.com/user/emails": [{ email: EMAIL, primary: true, verified: true }],
};

let app: TestDb;
const asked: string[] = [];
const fetched = spyOn(globalThis, "fetch");
const before = process.env.GITHUB_CLIENT_ID;

beforeAll(async () => {
  process.env.GITHUB_CLIENT_ID = "placeholder-client";
  app = await setupAppAuth(BASE);
  fetched.mockImplementation((async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    asked.push(url);
    return url in ANSWERS ? Response.json(ANSWERS[url]) : new Response(null, { status: 404 });
  }) as typeof fetch);
});
afterAll(() => {
  fetched.mockRestore();
  if (before === undefined) delete process.env.GITHUB_CLIENT_ID;
  else process.env.GITHUB_CLIENT_ID = before;
});

/** The cookies that an answer sets, as the next request sends them. */
const cookiesOf = (answer: Response) =>
  answer.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");

/** Signs in with GitHub as the page does, and comes back from there. */
async function signIn(): Promise<Response> {
  const toGitHub = await app.auth.handler(
    new Request(`${BASE}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { ...FROM, origin: BASE, "content-type": "application/json" },
      body: JSON.stringify({ provider: "github", callbackURL: "/pipelines" }),
    }),
  );
  const { url } = (await toGitHub.json()) as { url: string };
  const state = new URL(url).searchParams.get("state");
  return app.auth.handler(
    new Request(`${BASE}/api/auth/callback/github?code=placeholder&state=${state}`, {
      headers: { ...FROM, cookie: cookiesOf(toGitHub) },
    }),
  );
}

const keysOf = async () => {
  const [row] = await app.db.select().from(account);
  const { accessToken, refreshToken, idToken, accessTokenExpiresAt, refreshTokenExpiresAt } = row!;
  return { accessToken, refreshToken, idToken, accessTokenExpiresAt, refreshTokenExpiresAt };
};
const NONE = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
};

test("whoever signs in with GitHub gets in, and GitHub's key is not kept", async () => {
  const back = await signIn();
  expect([back.status, back.headers.get("location")]).toEqual([302, "/pipelines"]);
  expect(asked).toEqual(Object.keys(ANSWERS));

  const headers = { cookie: cookiesOf(back) };
  const signedIn = await app.auth.api.getSession({ headers: new Headers(headers) });
  expect(signedIn?.user).toMatchObject({ name: "Octo", email: EMAIL, emailVerified: true });
  expect(await app.db.select({ id: account.accountId }).from(account)).toEqual([{ id: "583231" }]);
  expect(await keysOf()).toEqual(NONE);
});

test("the next sign-in finds the same person, and empties a key that was kept before", async () => {
  await app.db.update(account).set({
    accessToken: "gho_old",
    refreshToken: "ghr_old",
    idToken: "old",
    accessTokenExpiresAt: new Date(0),
    refreshTokenExpiresAt: new Date(0),
  });
  const back = await signIn();
  expect(back.headers.get("location")).toBe("/pipelines");
  expect(await keysOf()).toEqual(NONE);

  const people = await app.db.select({ id: user.id }).from(user).where(eq(user.email, EMAIL));
  expect(people).toHaveLength(1);
  expect(await app.db.select().from(session)).toHaveLength(2);
});
