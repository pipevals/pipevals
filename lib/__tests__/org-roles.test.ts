import { beforeAll, describe, expect, test } from "bun:test";
import {
  createAuthenticatedUser,
  createMemberInOrg,
  setupTestDb,
} from "@/lib/pipeline/__tests__/api/setup";

const { auth } = await setupTestDb();

let organizationId: string;

beforeAll(async () => {
  ({ organizationId } = await createAuthenticatedUser());
});

/** What each role may do in its organization, asked as somebody who has it. */
describe.each([
  { role: "owner", removes: true, invites: true, deletes: true },
  { role: "admin", removes: true, invites: true, deletes: false },
  { role: "member", removes: false, invites: false, deletes: false },
  { role: "guest", removes: false, invites: false, deletes: false },
] as const)("the role $role", ({ role, removes, invites, deletes }) => {
  let may: (permissions: Record<string, string[]>) => Promise<boolean>;

  beforeAll(async () => {
    const { headers } = await createMemberInOrg(organizationId, role);
    may = (permissions) =>
      auth.api.hasPermission({ headers, body: { permissions } }).then(
        ({ success }) => success,
        () => false,
      );
  });

  test(`${removes ? "removes" : "can't remove"} a member`, async () => {
    expect(await may({ member: ["delete"] })).toBe(removes);
  });

  test(`${invites ? "invites" : "can't invite"} somebody`, async () => {
    expect(await may({ invitation: ["create"] })).toBe(invites);
  });

  test(`${deletes ? "deletes" : "can't delete"} the organization`, async () => {
    expect(await may({ organization: ["delete"] })).toBe(deletes);
  });
});
