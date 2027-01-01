import { NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import type { db } from "@/lib/db";
import { runCounts } from "@/lib/db/pipeline-schema";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** How many runs an organization can start in a day. Each item of an eval run is one. */
const MAX_RUNS_PER_DAY = 2000;

/**
 * Counts new runs of an organization towards its day, or refuses all of them
 * with the answer to send. Call it in the transaction that stores the runs, so
 * that they are counted only if they are stored. Two requests at once wait for
 * each other on the organization's row, so they can't both take the last runs.
 */
export async function takeRuns(
  tx: Transaction,
  organizationId: string,
  runs: number,
): Promise<{ error: NextResponse } | undefined> {
  const wanted = `This would start ${runs.toLocaleString("en-US")} ${runs === 1 ? "run" : "runs"}`;
  const limit = MAX_RUNS_PER_DAY.toLocaleString("en-US");
  if (runs > MAX_RUNS_PER_DAY) {
    const error = `${wanted}, but an organization can start at most ${limit} a day.`;
    return { error: NextResponse.json({ error }, { status: 400 }) };
  }

  // The day is the database's, so that all servers agree on it. A transaction
  // from just before midnight counts towards the day that has begun since.
  const today = sql`(now() at time zone 'utc')::date`;
  const before = sql<number>`case when ${runCounts.day} < ${today} then 0 else ${runCounts.runs} end`;
  const counted = await tx
    .insert(runCounts)
    .values({ organizationId, day: today, runs })
    .onConflictDoUpdate({
      target: runCounts.organizationId,
      set: { day: sql`greatest(${runCounts.day}, ${today})`, runs: sql`${before} + ${runs}` },
      setWhere: sql`${before} + ${runs} <= ${MAX_RUNS_PER_DAY}`,
    })
    .returning({ runs: runCounts.runs });
  if (counted.length > 0) return undefined;

  const [started] = await tx
    .select({ runs: before })
    .from(runCounts)
    .where(eq(runCounts.organizationId, organizationId));
  const left = MAX_RUNS_PER_DAY - started.runs;
  const some = left > 0 ? `only ${left.toLocaleString("en-US")}` : "none";
  const error = `${wanted}, but your organization has ${some} of today's ${limit} left. The count begins again at 00:00 UTC.`;
  return {
    error: NextResponse.json(
      { error },
      { status: 429, headers: { "Retry-After": String(secondsToMidnight(new Date())) } },
    ),
  };
}

function secondsToMidnight(now: Date) {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.ceil((midnight - now.getTime()) / 1000);
}
