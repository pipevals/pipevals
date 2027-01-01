import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { organization } from "better-auth/plugins/organization";
import { defaultRoles } from "better-auth/plugins/organization/access";
import { admin } from "better-auth/plugins/admin";
import { apiKey } from "@better-auth/api-key";
import { eq } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./db/schema";
import { apikey } from "./db/auth-schema";
import { guestRole, createGuestHooks } from "./auth-guest";
import { onlyOpenRoutes } from "./auth-routes";
import { SITE_TRUSTED_ORIGINS } from "./app-hosts";
import { createAutoInviteHook, DEFAULT_ORG_SLUG } from "./auto-invite";
import { NO_PROVIDER_KEYS } from "./provider-keys";

type AddMemberParams = Parameters<Parameters<typeof createAutoInviteHook>[1]>[0];

type AuthSettings = {
  secret: string;
  /** Sign-in with an email address and a password, for development. */
  passwords: boolean;
  /** Better Auth reads `BETTER_AUTH_URL` without it. */
  baseURL?: string;
};

/**
 * The app's sign-in. A function, so that the tests ask the same configuration
 * as the app, on a database of their own.
 */
export function createAuth(
  db: PgDatabase<PgQueryResultHKT, typeof schema>,
  { secret, passwords, baseURL }: AuthSettings,
) {
  const auth = betterAuth({
    secret,
    baseURL,
    trustedOrigins: [...SITE_TRUSTED_ORIGINS],
    database: drizzleAdapter(db, {
      provider: "pg",
    }),
    user: {
      additionalFields: {
        receiveUpdates: {
          type: "boolean",
          defaultValue: false,
          required: true,
        },
      },
    },
    emailAndPassword: {
      enabled: passwords,
    },
    socialProviders: {
      github: {
        clientId: process.env.GITHUB_CLIENT_ID!,
        clientSecret: process.env.GITHUB_CLIENT_SECRET!,
      },
    },
    rateLimit: {
      enabled: true,
      window: 10,
      max: 100,
      storage: "memory",
    },
    databaseHooks: {
      // A first sign-in writes the account, and every later one writes it again.
      account: {
        create: { before: async () => ({ data: NO_PROVIDER_KEYS }) },
        update: { before: async () => ({ data: NO_PROVIDER_KEYS }) },
      },
      user: {
        create: {
          after: createAutoInviteHook(db, (params) => addMemberFn(params)),
        },
        delete: {
          before: async (user) => {
            await db.update(apikey).set({ enabled: false }).where(eq(apikey.referenceId, user.id));
            return true;
          },
        },
      },
    },
    hooks: createGuestHooks(db),
    plugins: [
      organization({
        allowUserToCreateOrganization: false,
        organizationLimit: 5,
        // Everybody who signs in joins the demo, and a limit would lock them out.
        membershipLimit: (_user, { slug }) => (slug === DEFAULT_ORG_SLUG ? Infinity : 100),
        // These replace the library's roles, so its owner, admin and member are named too.
        roles: { ...defaultRoles, guest: guestRole },
      }),
      admin(),
      apiKey({
        apiKeyHeaders: ["x-api-key"],
        keyExpiration: {
          defaultExpiresIn: 60 * 60 * 24 * 90, // 90 days in seconds
        },
        rateLimit: {
          enabled: true,
          timeWindow: 60_000, // 1 minute
          maxRequests: 60, // 60 req/min per key
        },
      }),
      nextCookies(),
    ],
  });

  // The hook above calls this; `auth` can't reference itself in its own
  // initializer, so it goes through a function declared afterwards.
  const addMemberFn = (params: AddMemberParams): Promise<unknown> => auth.api.addMember(params);

  const handler = onlyOpenRoutes(auth.handler, { passwords });
  // `fetch` is the library's second name for its handler.
  return { ...auth, handler, fetch: handler };
}
