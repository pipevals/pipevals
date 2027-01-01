import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import { eq, and } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { member, user } from "@/lib/db/schema";
import { pipelines, pipelineNodes, pipelineEdges, datasets } from "@/lib/db/pipeline-schema";
import { headers } from "next/headers";
import { createAutoInviteHook, isAutoInviteEnabled } from "@/lib/auto-invite";

type AuthError = { error: NextResponse };
type AuthSuccess = {
  session: Awaited<ReturnType<typeof auth.api.getSession>> & {};
  userId: string;
  organizationId: string;
  role: string;
};

/** Result from API key verification — no session, org inferred later. */
type ApiKeyAuthResult = {
  fromApiKey: true;
  userId: string;
  organizationId: null;
};

/** Pipeline result when authenticated via API key — no session object. */
type ApiKeyPipelineResult<P> = {
  fromApiKey: true;
  userId: string;
  organizationId: string;
  role: string;
  pipeline: P;
};

type AuthOptions = { write?: boolean; apiKey?: boolean };

/**
 * Whether a ban holds now. The library asks this only when somebody signs in,
 * so a session or a key from before would go on.
 */
function isBanned(person: { banned?: boolean | null; banExpires?: Date | null }): boolean {
  return Boolean(person.banned) && !(person.banExpires && person.banExpires <= new Date());
}

/** The session, or null for nobody and for somebody who is banned. */
async function getSession(reqHeaders: Headers) {
  const session = await auth.api.getSession({ headers: reqHeaders });
  return session && !isBanned(session.user) ? session : null;
}

/**
 * Attempts API key authentication. Returns the verified userId or null.
 */
async function verifyApiKey(reqHeaders: Headers): Promise<ApiKeyAuthResult | null> {
  const apiKeyHeader = reqHeaders.get("x-api-key");
  if (!apiKeyHeader) return null;

  const result = await auth.api.verifyApiKey({
    body: { key: apiKeyHeader },
  });

  if (!result.valid || !result.key) return null;

  const owner = await db.query.user.findFirst({
    where: eq(user.id, result.key.referenceId),
    columns: { banned: true, banExpires: true },
  });
  if (!owner || isBanned(owner)) return null;

  return {
    fromApiKey: true,
    userId: result.key.referenceId,
    organizationId: null,
  };
}

/**
 * Gets the authenticated session with an active organization, and the user's
 * role in it. It asks the member table each time, because a session keeps its
 * active organization after an owner removes the user from it. Someone who
 * isn't a member gets a 403.
 *
 * With `{ write: true }`: blocks guests with 403.
 * With `{ apiKey: true }`: also accepts x-api-key header (org inferred later by caller).
 */
export async function requireAuth(
  options: AuthOptions & { apiKey: true },
): Promise<AuthError | AuthSuccess | ApiKeyAuthResult>;
export async function requireAuth(options?: AuthOptions): Promise<AuthError | AuthSuccess>;
export async function requireAuth(
  options?: AuthOptions,
): Promise<AuthError | AuthSuccess | ApiKeyAuthResult> {
  const reqHeaders = await headers();

  // API key path: verify key, return userId (org inferred later by caller)
  if (options?.apiKey) {
    const apiKeyResult = await verifyApiKey(reqHeaders);
    if (apiKeyResult) return apiKeyResult;
    // Fall through to cookie auth if no x-api-key header present
  }

  const session = await getSession(reqHeaders);

  if (!session) {
    return {
      error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  const organizationId = session.session.activeOrganizationId;
  if (!organizationId) {
    return {
      error: NextResponse.json(
        { error: "No active organization. Set one first." },
        { status: 403 },
      ),
    };
  }

  const membership = await db.query.member.findFirst({
    where: and(eq(member.userId, session.user.id), eq(member.organizationId, organizationId)),
  });

  if (!membership) {
    return {
      error: NextResponse.json({ error: "Not a member of this organization" }, { status: 403 }),
    };
  }

  if (options?.write && membership.role === "guest") {
    return {
      error: NextResponse.json({ error: "Insufficient permissions" }, { status: 403 }),
    };
  }

  return { session, userId: session.user.id, organizationId, role: membership.role };
}

const inviteToDemo = createAutoInviteHook(db, (params) => auth.api.addMember(params));

/**
 * Page-level auth: returns session + organizationId or redirects to sign-in.
 * Handles auto-invite for demo orgs.
 */
export async function requireSessionWithOrg() {
  const reqHeaders = await headers();
  const session = await getSession(reqHeaders);
  if (!session) redirect("/sign-in");

  let organizationId = session.session.activeOrganizationId;

  if (!organizationId && isAutoInviteEnabled()) {
    const findMembership = () =>
      db.query.member.findFirst({ where: eq(member.userId, session.user.id) });
    let anyMembership = await findMembership();
    if (!anyMembership) {
      // The invitation can fail when somebody registers. Without a second one,
      // every visit from then on would end at the sign-in page.
      await inviteToDemo(session.user);
      anyMembership = await findMembership();
    }
    if (!anyMembership) redirect("/sign-in");

    organizationId = anyMembership.organizationId;
    await auth.api.setActiveOrganization({
      headers: reqHeaders,
      body: { organizationId },
    });
  }

  if (!organizationId) redirect("/sign-in");

  const membership = await db.query.member.findFirst({
    where: and(eq(member.userId, session.user.id), eq(member.organizationId, organizationId)),
  });
  if (!membership) redirect("/sign-in");

  return { session, user: session.user, organizationId, role: membership.role };
}

type PipelineRow = typeof pipelines.$inferSelect;
type NodeRow = typeof pipelineNodes.$inferSelect;
type EdgeRow = typeof pipelineEdges.$inferSelect;

type PipelineWithGraph = PipelineRow & { nodes: NodeRow[]; edges: EdgeRow[] };
type PipelineOptions = {
  withGraph?: boolean;
  write?: boolean;
  apiKey?: boolean;
};

/**
 * Auth + pipeline ownership check. Returns 401/403/404 or the pipeline
 * scoped to the user's active organization.
 * Pass `{ withGraph: true }` to include nodes and edges.
 * Pass `{ write: true }` to block guest users.
 * Also accepts `true` as shorthand for `{ withGraph: true }` (backward compat).
 */
// Overloads with `apiKey: true` include ApiKeyPipelineResult (no session).
// Overloads without it return session-based results only.
// TS resolves top-to-bottom, so `options: true` (backward-compat shorthand)
// skips the first overload (requires object with apiKey: true) and matches the second.
export async function requirePipeline(
  pipelineId: string,
  options: {
    withGraph: true;
    write?: boolean;
    apiKey: true;
  },
): Promise<
  | AuthError
  | (AuthSuccess & { pipeline: PipelineWithGraph })
  | ApiKeyPipelineResult<PipelineWithGraph>
>;
export async function requirePipeline(
  pipelineId: string,
  options: true | { withGraph: true; write?: boolean; apiKey?: false },
): Promise<AuthError | (AuthSuccess & { pipeline: PipelineWithGraph })>;
export async function requirePipeline(
  pipelineId: string,
  options: { withGraph?: false; write?: boolean; apiKey: true },
): Promise<
  AuthError | (AuthSuccess & { pipeline: PipelineRow }) | ApiKeyPipelineResult<PipelineRow>
>;
export async function requirePipeline(
  pipelineId: string,
  options?: false | { withGraph?: false; write?: boolean; apiKey?: false },
): Promise<AuthError | (AuthSuccess & { pipeline: PipelineRow })>;
export async function requirePipeline(
  pipelineId: string,
  options?: boolean | PipelineOptions,
): Promise<
  | AuthError
  | (AuthSuccess & { pipeline: PipelineRow | PipelineWithGraph })
  | ApiKeyPipelineResult<PipelineRow | PipelineWithGraph>
> {
  const opts: PipelineOptions =
    typeof options === "boolean" ? { withGraph: options } : (options ?? {});

  const authResult = opts.apiKey
    ? await requireAuth({ write: opts.write, apiKey: true })
    : await requireAuth({ write: opts.write });
  if ("error" in authResult) return authResult;

  // API key path: look up pipeline by ID, then verify membership in its org.
  if ("fromApiKey" in authResult) {
    const pipeline = opts.withGraph
      ? await db.query.pipelines.findFirst({
          where: eq(pipelines.id, pipelineId),
          with: { nodes: true, edges: true },
        })
      : await db.query.pipelines.findFirst({
          where: eq(pipelines.id, pipelineId),
        });

    if (!pipeline) {
      return {
        error: NextResponse.json({ error: "Pipeline not found" }, { status: 404 }),
      };
    }

    const membership = await db.query.member.findFirst({
      where: and(
        eq(member.userId, authResult.userId),
        eq(member.organizationId, pipeline.organizationId),
      ),
    });

    if (!membership) {
      return {
        error: NextResponse.json({ error: "Pipeline not found" }, { status: 404 }),
      };
    }

    if (opts.write && membership.role === "guest") {
      return {
        error: NextResponse.json({ error: "Insufficient permissions" }, { status: 403 }),
      };
    }

    return {
      fromApiKey: true as const,
      userId: authResult.userId,
      organizationId: pipeline.organizationId,
      role: membership.role,
      pipeline,
    };
  }

  // Cookie path: pipeline scoped to active org.
  const where = and(
    eq(pipelines.id, pipelineId),
    eq(pipelines.organizationId, authResult.organizationId),
  );

  const pipeline = opts.withGraph
    ? await db.query.pipelines.findFirst({
        where,
        with: { nodes: true, edges: true },
      })
    : await db.query.pipelines.findFirst({ where });

  if (!pipeline) {
    return {
      error: NextResponse.json({ error: "Pipeline not found" }, { status: 404 }),
    };
  }

  return { ...authResult, pipeline };
}

type DatasetRow = typeof datasets.$inferSelect;

/**
 * Auth + dataset ownership check. Returns 401/403/404 or the dataset
 * scoped to the user's active organization.
 * Pass `{ write: true }` to block guest users.
 */
export async function requireDataset(
  datasetId: string,
  options?: AuthOptions,
): Promise<AuthError | (AuthSuccess & { dataset: DatasetRow })> {
  const authResult = await requireAuth({ write: options?.write });
  if ("error" in authResult) return authResult;

  const where = and(
    eq(datasets.id, datasetId),
    eq(datasets.organizationId, authResult.organizationId),
  );

  const dataset = await db.query.datasets.findFirst({ where });

  if (!dataset) {
    return {
      error: NextResponse.json({ error: "Dataset not found" }, { status: 404 }),
    };
  }

  return { ...authResult, dataset };
}
