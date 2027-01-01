import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { member, user } from "@/lib/db/schema";
import { DEFAULT_ORG_SLUG, isAutoInviteEnabled } from "@/lib/auto-invite";
import { setActiveHeaders, setupMocks, setupTestDb } from "@/lib/pipeline/__tests__/api/setup";

const { auth, db } = await setupMocks();
const { test: make } = await setupTestDb();
const { requireSessionWithOrg } = await import("@/lib/api/auth");

const original = process.env.BETTER_AUTH_URL;

afterAll(() => {
  if (original !== undefined) {
    process.env.BETTER_AUTH_URL = original;
  } else {
    delete process.env.BETTER_AUTH_URL;
  }
});

describe("isAutoInviteEnabled", () => {
  test("returns false when BETTER_AUTH_URL is not set", () => {
    delete process.env.BETTER_AUTH_URL;
    expect(isAutoInviteEnabled()).toBe(false);
  });

  test("returns true for localhost", () => {
    process.env.BETTER_AUTH_URL = "http://localhost:3000";
    expect(isAutoInviteEnabled()).toBe(true);
  });

  test("returns true for pipevals.com", () => {
    process.env.BETTER_AUTH_URL = "https://pipevals.com";
    expect(isAutoInviteEnabled()).toBe(true);
  });

  test("returns true for www.pipevals.com", () => {
    process.env.BETTER_AUTH_URL = "https://www.pipevals.com";
    expect(isAutoInviteEnabled()).toBe(true);
  });

  test("returns false for a non-allowed hostname", () => {
    process.env.BETTER_AUTH_URL = "https://staging.other-domain.com";
    expect(isAutoInviteEnabled()).toBe(false);
  });

  test("returns false for an invalid URL", () => {
    process.env.BETTER_AUTH_URL = "not-a-url";
    expect(isAutoInviteEnabled()).toBe(false);
  });
});

/** Registers somebody through the app's own configuration, hooks included. */
async function register(): Promise<string> {
  const { user } = await auth.api.signUpEmail({
    body: { name: "New", email: `${crypto.randomUUID()}@test.com`, password: "a-long-password" },
  });
  return user.id;
}

const placesOf = (userId: string) =>
  db
    .select({ organizationId: member.organizationId, role: member.role })
    .from(member)
    .where(eq(member.userId, userId));

async function createOrg(name: string, slug = name.toLowerCase()): Promise<string> {
  const org = await make.saveOrganization!(make.createOrganization!({ name, slug }));
  return org.id as string;
}

/** Fills an organization with 100 members, where the library stops by itself. */
async function fill(organizationId: string) {
  const ids = Array.from({ length: 100 }, () => crypto.randomUUID());
  await db
    .insert(user)
    .values(ids.map((id) => ({ id, name: "Guest", email: `${id}@test.com`, role: "user" })));
  await db.insert(member).values(
    ids.map((id) => ({
      id,
      userId: id,
      organizationId,
      role: "guest",
      createdAt: new Date(),
    })),
  );
}

/** Somebody who has no place, as after an invitation that failed, and opens a page. */
async function visitWithoutPlace(before: (userId: string) => Promise<unknown> = async () => {}) {
  const { id: userId } = await make.saveUser(make.createUser({}));
  const { headers } = await make.login({ userId });
  await before(userId);
  setActiveHeaders(headers);
  const visit = await requireSessionWithOrg().then(
    ({ organizationId, role }) => ({ organizationId, role }),
    (error: { digest: string }) => error.digest.split(";")[2],
  );
  return { visit, places: await placesOf(userId) };
}

beforeEach(() => {
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
});

describe("before the demo organization exists", () => {
  test("a registration succeeds without a place", async () => {
    expect(await placesOf(await register())).toEqual([]);
  });

  test("a visit ends at the sign-in page", async () => {
    expect(await visitWithoutPlace()).toEqual({ visit: "/sign-in", places: [] });
  });
});

describe("with the demo organization", () => {
  let place: { organizationId: string; role: string };

  beforeAll(async () => {
    place = { organizationId: await createOrg("Demo", DEFAULT_ORG_SLUG), role: "guest" };
  });

  test("a registration gives one place, as a guest", async () => {
    expect(await placesOf(await register())).toEqual([place]);
  });

  test("a registration on another host gives none", async () => {
    process.env.BETTER_AUTH_URL = "https://staging.other-domain.com";
    expect(await placesOf(await register())).toEqual([]);
  });

  test("a visit makes up for an invitation that failed", async () => {
    expect(await visitWithoutPlace()).toEqual({ visit: place, places: [place] });
  });

  test("a visit on another host ends at the sign-in page", async () => {
    process.env.BETTER_AUTH_URL = "https://staging.other-domain.com";
    expect(await visitWithoutPlace()).toEqual({ visit: "/sign-in", places: [] });
  });

  test("a visit gives no place to somebody who is banned", async () => {
    const ban = (id: string) => db.update(user).set({ banned: true }).where(eq(user.id, id));
    expect(await visitWithoutPlace(ban)).toEqual({ visit: "/sign-in", places: [] });
  });

  test("a visit opens the organization that somebody belongs to, and adds no other", async () => {
    const own = { organizationId: await createOrg("Own"), role: "member" };
    const join = (userId: string) => make.addMember!({ userId, ...own });
    expect(await visitWithoutPlace(join)).toEqual({ visit: own, places: [own] });
  });

  test("there is a place for everybody", async () => {
    await fill(place.organizationId);
    expect(await placesOf(await register())).toEqual([place]);
    expect((await visitWithoutPlace()).visit).toEqual(place);
  });
});

test("any other organization has 100 members at most", async () => {
  const organizationId = await createOrg("Other");
  await fill(organizationId);
  const userId = await register();
  const body = { userId, organizationId, role: "member" } as const;
  const answer = await auth.api.addMember({ body }).then(
    () => "added",
    (error: Error) => error.message,
  );
  expect(answer).toBe("Organization membership limit reached");
});
