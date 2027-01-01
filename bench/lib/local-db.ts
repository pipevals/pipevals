// The benchmarks write thousands of rows. They only ever run against a
// database on this machine, and clean up the pipelines they create.

import "dotenv/config";

const url = process.env.DATABASE_URL ?? "";
const host = (() => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
})();

if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
  console.error("The benchmarks need DATABASE_URL to point at a local database; refusing to run.");
  process.exit(1);
}

const { db } = await import("@/lib/db");
const { organization, user } = await import("@/lib/db/auth-schema");
const { datasets, pipelines, runCounts } = await import("@/lib/db/pipeline-schema");
const { eq, and, like } = await import("drizzle-orm");

export { db };

/** The seeded demo organization and user (`bun run db:seed`). */
export async function demoOwner() {
  const [org] = await db.select().from(organization).where(eq(organization.slug, "demo"));
  const [owner] = await db.select().from(user).where(eq(user.email, "demo@pipe.evals"));
  if (!org || !owner) {
    console.error("No demo organization; run `bun run db:seed` first.");
    process.exit(1);
  }
  return { organizationId: org.id, userId: owner.id };
}

/**
 * Deletes the pipelines and datasets a benchmark created; the rest cascades.
 * The day's count of runs goes too, or it would stop the next benchmark.
 */
export async function cleanup(organizationId: string) {
  await db
    .delete(pipelines)
    .where(and(eq(pipelines.organizationId, organizationId), like(pipelines.slug, "bench-%")));
  await db
    .delete(datasets)
    .where(and(eq(datasets.organizationId, organizationId), like(datasets.name, "bench-%")));
  await db.delete(runCounts).where(eq(runCounts.organizationId, organizationId));
}
