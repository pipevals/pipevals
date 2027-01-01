import { beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { authClient } from "@/lib/auth-client";
import { createAuth } from "@/lib/create-auth";
import { setupAppAuth, type TestDb } from "@/lib/pipeline/__tests__/api/setup";

const BASE = "http://localhost:3000";

/** Called by the app's pages, as the last test checks. */
const CALLED = [
  "/api-key/create",
  "/api-key/delete",
  "/api-key/list",
  "/sign-in/social",
  "/sign-out",
];
/** The form on the sign-in page in development. */
const PASSWORD_FORM = "/sign-in/email";
/** Where GitHub sends people back, and where the library sends a failed sign-in. */
const LANDED_ON = ["/callback/github", "/error"];

const OPEN = [...CALLED, ...LANDED_ON].sort();

/** Every route that the library and its plugins mount, those of their next version included. */
function mountedRoutes(auth: TestDb["auth"]): string[] {
  const endpoints = Object.values(auth.api) as { path?: string }[];
  const paths = endpoints.flatMap(({ path }) => (path ? [path] : []));
  return [...new Set(paths)].flatMap((path) =>
    path === "/callback/:id"
      ? ["/callback/github", "/callback/google"]
      : [path.replace(/:\w+/g, "anything")],
  );
}

/** Asks for a route with both methods: the library says 404 to the wrong one as well. */
const ask = (auth: TestDb["auth"], route: string, headers: HeadersInit = {}) =>
  Promise.all(
    ["GET", "POST"].map((method) =>
      auth.handler(
        new Request(`${BASE}/api/auth${route}`, {
          method,
          headers: { origin: BASE, "content-type": "application/json", ...headers },
          body: method === "POST" ? "{}" : undefined,
        }),
      ),
    ),
  );

async function openRoutes(auth: TestDb["auth"]): Promise<string[]> {
  const open: string[] = [];
  for (const route of mountedRoutes(auth)) {
    const answers = await ask(auth, route);
    if (answers.some(({ status }) => status !== 404)) open.push(route);
  }
  return open.sort();
}

let app: TestDb;

beforeAll(async () => {
  app = await setupAppAuth(BASE);
});

describe("the sign-in library answers", () => {
  test("only on the routes that the app uses", async () => {
    const mounted = mountedRoutes(app.auth);
    expect(mounted).toEqual(expect.arrayContaining([...OPEN, "/organization/list-members"]));
    expect(await openRoutes(app.auth)).toEqual([...OPEN, PASSWORD_FORM].sort());
  });

  test("not to the password form on the live site", async () => {
    const secret = "test-secret-at-least-32-characters-long";
    const live = createAuth(app.db, { secret, baseURL: BASE, passwords: false });
    expect(await openRoutes(live)).toEqual(OPEN);
  });

  test("only to a path that is spelled as in the list", async () => {
    for (const path of ["/api/auth/error/", "/api/auth//error", "/api/auth/%65rror", "/error"]) {
      const answer = await app.auth.handler(new Request(BASE + path));
      expect(answer.status).toBe(404);
    }
  });
});

test("a guest learns nobody's name or mail address", async () => {
  const { auth, test: make } = app;
  const { id } = await make.saveOrganization!(make.createOrganization!({ name: "Demo" }));
  const organizationId = id as string;
  const join = async (name: string, role: string) => {
    const person = await make.saveUser(make.createUser({ name, email: `${name}@example.com` }));
    await make.addMember!({ userId: person.id, organizationId, role });
    return person.id;
  };
  await join("somebody-else", "owner");
  const userId = await join("a-guest", "guest");

  for (const route of mountedRoutes(auth)) {
    // A new session for each route, because some of them end it.
    const { headers } = await make.login({ userId });
    await auth.api.setActiveOrganization({ headers, body: { organizationId } });
    const cookie = headers.get("cookie")!;
    for (const answer of await ask(auth, `${route}?organizationId=${organizationId}`, { cookie })) {
      expect(`${route}: ${await answer.text()}`).not.toContain("somebody-else");
    }
  }
});

test("every call of the pages goes to an open route, and no route is open without one", async () => {
  const root = join(import.meta.dir, "../..");
  const called = new Set<string>();
  const customFetchImpl = async (input: RequestInfo | URL) => {
    called.add(new URL(String(input)).pathname.replace("/api/auth", ""));
    return Response.json(null);
  };

  for (const file of new Bun.Glob("{app,components,lib}/**/*.{ts,tsx}").scanSync(root)) {
    if (file.includes("__tests__") || file === "lib/auth-client.ts") continue;
    const source = await Bun.file(join(root, file)).text();
    const names = source.match(/import \{([^}]+)\} from "@\/lib\/auth-client"/)?.[1].split(",");
    for (const name of names ?? []) {
      const calls = [...source.matchAll(new RegExp(`\\b${name.trim()}((?:\\.\\w+)*)\\(`, "g"))];
      if (calls.length === 0) throw new Error(`${file} imports ${name.trim()} without a call`);
      for (const [call] of calls) {
        // The client itself turns a call into the address that it asks.
        let target: unknown = authClient;
        for (const step of call.slice(0, -1).split(".")) {
          if (step !== "authClient") target = (target as Record<string, unknown>)[step];
        }
        await (target as (args: object) => Promise<unknown>)({ fetchOptions: { customFetchImpl } });
      }
    }
  }

  expect([...called].sort()).toEqual([...CALLED, PASSWORD_FORM].sort());
});
