import { handleCallback } from "@vercel/queue";
import { isNotNull, lt, or } from "drizzle-orm";
import { db } from "@/lib/db";
import { account, session } from "@/lib/db/schema";
import { NO_PROVIDER_KEYS } from "@/lib/provider-keys";

/** A sign-in holds an IP address and the name of a browser. */
const ENDED_SIGN_INS_KEPT_DAYS = 30;

/** The library deletes a sign-in that has ended only if its cookie comes back. */
function deleteEndedSignIns() {
  const end = new Date(Date.now() - ENDED_SIGN_INS_KEPT_DAYS * 24 * 60 * 60 * 1000);
  return db.delete(session).where(lt(session.expiresAt, end)).returning({ id: session.id });
}

/** A sign-in keeps no key (lib/create-auth.ts). Accounts from before 2027 hold some. */
function emptyProviderKeys() {
  return db
    .update(account)
    .set(NO_PROVIDER_KEYS)
    .where(
      or(
        isNotNull(account.accessToken),
        isNotNull(account.refreshToken),
        isNotNull(account.idToken),
      ),
    )
    .returning({ id: account.id });
}

/**
 * Every night, what the site keeps about people without a use goes. On Vercel,
 * the schedule in `vercel.json` writes to this topic, and only the queue can
 * call the route.
 */
export const POST = handleCallback(
  async () => {
    try {
      const [signIns, accounts] = await Promise.all([deleteEndedSignIns(), emptyProviderKeys()]);
      console.log(
        `[housekeeping] deleted ${signIns.length} sign-ins, emptied the keys of ${accounts.length} accounts`,
      );
    } catch (error) {
      // The queue's library says nothing about an error that it tries again.
      console.error("[housekeeping] failed:", error);
      throw error;
    }
  },
  {
    visibilityTimeoutSeconds: 60,
    // Again after ten minutes, four times. Then the next night does this one's work too.
    retry: (_error, { deliveryCount }) =>
      deliveryCount < 5 ? { afterSeconds: 600 } : { acknowledge: true },
  },
);
