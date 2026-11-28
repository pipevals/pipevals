import type { Metadata } from "next";
import type { ReactNode } from "react";

import { AnalystGrid } from "@/components/pipeline/metrics/analyst-grid";
import { evalRunPoints, metricNames, metricRuns } from "@/lib/lab/fixtures";

export const metadata: Metadata = { title: "Metrics page lab" };

// Edge cases, derived from the fixtures: a young pipeline (its first 14 runs
// and a single eval run), and the latest Support Tickets run made worse.
const earlyRuns = metricRuns.slice(0, 14);
const oneEvalRun = evalRunPoints.slice(0, 1);
const regressedEvalRuns = evalRunPoints.map((p) =>
  p.evalRunId === "eval-f"
    ? { ...p, metrics: { ...p.metrics, accuracy: 0.69, latencyMs: 2150 } }
    : p,
);

export default function MetricsLab() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-12 pb-24">
      <header className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold text-foreground">Metrics page</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          The metrics view as it ships, on the fixtures: 48 runs over November
          with a prompt change on Nov 14, four failures, and six eval runs on
          two datasets. Below it, the same view at the edges.
        </p>
      </header>

      <AnalystGrid
        runs={metricRuns}
        metricNames={metricNames}
        evalRuns={evalRunPoints}
      />

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-muted-foreground">
          At the edges
        </h2>
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <Case title="No runs yet">
            <AnalystGrid runs={[]} metricNames={metricNames} evalRuns={[]} />
          </Case>
          <Case title="One eval run" note="A young pipeline: 14 runs.">
            <AnalystGrid
              runs={earlyRuns}
              metricNames={metricNames}
              evalRuns={oneEvalRun}
            />
          </Case>
          <Case
            title="A regression"
            note="The latest Support Tickets run with lower accuracy and slower answers."
            wide
          >
            <AnalystGrid
              runs={metricRuns}
              metricNames={metricNames}
              evalRuns={regressedEvalRuns}
            />
          </Case>
        </div>
      </section>
    </div>
  );
}

function Case({
  title,
  note,
  wide,
  children,
}: {
  title: string;
  note?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <figure
      className={
        wide
          ? "flex min-w-0 flex-col gap-4 rounded-lg p-4 ring-1 ring-border lg:col-span-2"
          : "flex min-w-0 flex-col gap-4 rounded-lg p-4 ring-1 ring-border"
      }
    >
      <figcaption className="flex flex-col gap-0.5">
        <span className="text-sm font-medium text-foreground">{title}</span>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </figcaption>
      {children}
    </figure>
  );
}
