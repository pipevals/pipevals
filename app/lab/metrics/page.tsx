import type { Metadata } from "next";
import type { ReactNode } from "react";

import { AnalystGrid } from "@/components/lab/metrics/analyst-grid";
import { CurrentMetrics } from "@/components/lab/metrics/current";
import { ReleaseCheck } from "@/components/lab/metrics/release-check";
import { TrendLines } from "@/components/lab/metrics/trend-lines";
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

const variants = [
  { letter: "A", name: "Current" },
  { letter: "B", name: "Trend lines" },
  { letter: "C", name: "Release check" },
  { letter: "D", name: "Analyst grid" },
];

export default function MetricsLab() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-16 pb-24">
      <header className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Metrics page
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          The page as it ships, then three directions for it, all on the same
          fixtures: 48 runs over November with a prompt change on Nov 14, four
          failures, and six eval runs on two datasets. Under each variant, the
          same component with no runs and with a single eval run.
        </p>
        <nav aria-label="Variants">
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {variants.map((v) => (
              <li key={v.letter}>
                <a
                  href={`#variant-${v.letter}`}
                  className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  {v.letter}. {v.name}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <Variant
        letter="A"
        name="Current"
        purpose="The page as it ships: four stat cards, eval-run sparklines and two line charts that put every metric on one axis."
        edgeCases={
          <>
            <Case title="No runs yet">
              <CurrentMetrics runs={[]} evalRuns={[]} />
            </Case>
            <Case title="One eval run" note="The eval-run views are hidden.">
              <CurrentMetrics runs={earlyRuns} evalRuns={oneEvalRun} />
            </Case>
          </>
        }
      >
        <CurrentMetrics runs={metricRuns} evalRuns={evalRunPoints} />
      </Variant>

      <Variant
        letter="B"
        name="Trend lines"
        purpose="Trend first: is quality going up or down, and since when? One track per metric, each on its own scale, on a shared time axis with the shift marked and the last week against the week before."
        edgeCases={
          <>
            <Case title="No runs yet">
              <TrendLines runs={[]} metricNames={metricNames} evalRuns={[]} />
            </Case>
            <Case
              title="One eval run"
              note="A young pipeline: 14 runs, no shift yet."
            >
              <TrendLines
                runs={earlyRuns}
                metricNames={metricNames}
                evalRuns={oneEvalRun}
              />
            </Case>
          </>
        }
      >
        <TrendLines
          runs={metricRuns}
          metricNames={metricNames}
          evalRuns={evalRunPoints}
        />
      </Variant>

      <Variant
        letter="C"
        name="Release check"
        purpose="Comparison first: did the latest change regress anything? Each dataset's latest eval run against the one before it on the same dataset, then every run's duration and failures."
        edgeCases={
          <>
            <Case title="No runs yet">
              <ReleaseCheck runs={[]} metricNames={metricNames} evalRuns={[]} />
            </Case>
            <Case title="One eval run" note="A young pipeline: 14 runs.">
              <ReleaseCheck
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
              <ReleaseCheck
                runs={metricRuns}
                metricNames={metricNames}
                evalRuns={regressedEvalRuns}
              />
            </Case>
          </>
        }
      >
        <ReleaseCheck
          runs={metricRuns}
          metricNames={metricNames}
          evalRuns={evalRunPoints}
        />
      </Variant>

      <Variant
        letter="D"
        name="Analyst grid"
        purpose="Density first, for digging in: every run against every metric, the distributions behind the averages, step durations and every eval run in one table."
        edgeCases={
          <>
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
          </>
        }
      >
        <AnalystGrid
          runs={metricRuns}
          metricNames={metricNames}
          evalRuns={evalRunPoints}
        />
      </Variant>
    </div>
  );
}

function Variant({
  letter,
  name,
  purpose,
  edgeCases,
  children,
}: {
  letter: string;
  name: string;
  purpose: string;
  edgeCases: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={`variant-${letter}`}
      aria-labelledby={`variant-${letter}-title`}
      className="flex scroll-mt-6 flex-col gap-6"
    >
      <div className="flex flex-col gap-1 border-b border-border pb-4">
        <h2
          id={`variant-${letter}-title`}
          className="text-lg font-semibold text-foreground"
        >
          {letter}. {name}
        </h2>
        <p className="max-w-2xl text-sm text-muted-foreground">{purpose}</p>
      </div>
      {children}
      <div className="flex flex-col gap-3 pt-4">
        <h3 className="text-sm font-medium text-muted-foreground">
          {letter} at the edges
        </h3>
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {edgeCases}
        </div>
      </div>
    </section>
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
