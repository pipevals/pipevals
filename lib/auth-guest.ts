import { createAuthMiddleware, APIError, getSessionFromCtx } from "better-auth/api";
import { defaultAc } from "better-auth/plugins/organization/access";
import type { Role } from "better-auth/plugins/access";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./db/schema";

export const guestRole = defaultAc.newRole({}) as unknown as Role<Record<string, string[]>>;

/** API key write endpoints that guests must not access. */
const GUEST_BLOCKED_API_KEY_PATHS = new Set([
  "/api-key/create",
  "/api-key/delete",
  "/api-key/delete-all-expired-api-keys",
  "/api-key/update",
]);

/**
 * Keeps guests from changing API keys. Somebody without a place in the open
 * organization, or without an open one, may do no more than a guest.
 */
export function createGuestHooks(db: PgDatabase<PgQueryResultHKT, typeof schema>) {
  return {
    before: createAuthMiddleware(async (ctx) => {
      if (!GUEST_BLOCKED_API_KEY_PATHS.has(ctx.path)) return;

      const session = await getSessionFromCtx(ctx);
      if (!session) return;

      const activeOrgId = session.session.activeOrganizationId as string | undefined;
      const memberRecord = activeOrgId
        ? await db.query.member.findFirst({
            where: (m, { and, eq }) =>
              and(eq(m.userId, session.user.id), eq(m.organizationId, activeOrgId)),
          })
        : undefined;

      if (!memberRecord || memberRecord.role === "guest") {
        throw new APIError("FORBIDDEN", {
          message: "Insufficient permissions",
        });
      }
    }),
  };
}
