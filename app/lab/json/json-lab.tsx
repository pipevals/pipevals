"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { CheckmarkCircle01Icon, Copy01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { StatusBadge } from "@/components/pipeline/nodes/status-badge";
import { TaskDisplayData } from "@/components/pipeline/task-display-data";
import { ShapeSummary } from "@/components/json-viewer/shape-summary";
import { stepOutputPath } from "@/components/json-viewer/dot-path";
import {
  datasetItems,
  judgeInput,
  stepFixtures,
  triggerPayload,
  type StepFixture,
} from "@/lib/lab/fixtures";
import { resolveDisplayData } from "@/lib/pipeline/walker/human-review";
import type { StepInput } from "@/lib/pipeline/types";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

const reviewDisplay = resolveDisplayData(
  {
    Prompt: "trigger.prompt",
    Answer: "steps.generate",
    Metadata: "trigger.metadata",
  },
  judgeInput as unknown as StepInput,
);

export function JsonLab() {
  return (
    <div className="flex flex-col gap-12">
      <header className="flex max-w-2xl flex-col gap-1">
        <h1 className="text-lg font-semibold text-foreground">JSON viewer</h1>
        <p className="text-sm text-muted-foreground">
          The JSON viewer as it ships, on every fixture step. Hover a key to see
          its dot-path; copying it gives the text a step config expects.
        </p>
      </header>

      <section aria-labelledby="panel-heading" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2
            id="panel-heading"
            className="text-sm font-semibold text-foreground"
          >
            Run viewer result panel
          </h2>
          <p className="text-xs text-muted-foreground">
            The 320px aside for each step, and the trigger payload it shows when
            no step is selected.
          </p>
        </div>
        <div className="overflow-x-auto pb-2">
          <div className="flex w-max gap-6">
            <TriggerFrame />
            {stepFixtures.map((step) => (
              <StepFrame key={step.id} step={step} />
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="review-heading" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2
            id="review-heading"
            className="text-sm font-semibold text-foreground"
          >
            Review task display data
          </h2>
          <p className="text-xs text-muted-foreground">
            The wider main panel a reviewer reads, from a display config of the
            trigger&apos;s prompt and metadata and the generate step&apos;s
            output.
          </p>
        </div>
        <div className="max-w-4xl overflow-hidden rounded-lg border border-border bg-background">
          <TaskDisplayData displayData={reviewDisplay} />
        </div>
      </section>

      <section aria-labelledby="stress-heading" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2
            id="stress-heading"
            className="text-sm font-semibold text-foreground"
          >
            A large value
          </h2>
          <p className="text-xs text-muted-foreground">
            25 dataset items as one step&apos;s output, in the 320px panel.
          </p>
        </div>
        <PanelShell
          title="Load items"
          type="transform"
          status="completed"
          className="h-[34rem]"
          label="A large value"
        >
          <Section
            label="Output"
            copyValue={JSON.stringify(datasetItems, null, 2)}
          >
            <ShapeSummary
              value={datasetItems}
              label="Output"
              rootPath={stepOutputPath("load_items")}
            />
          </Section>
        </PanelShell>
      </section>
    </div>
  );
}

function PanelShell({
  title,
  type,
  status,
  label,
  className,
  children,
}: {
  title: string;
  type: string;
  status: StepFixture["status"];
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <aside
      aria-label={label}
      className={cn(
        "flex w-80 shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-background",
        className,
      )}
    >
      <div className="border-b border-border px-4 py-3">
        <div className="flex items-center justify-between">
          <p className="truncate text-sm font-medium text-foreground">
            {title}
          </p>
          <StatusBadge status={status} />
        </div>
        <p className="mt-0.5 text-[11px] text-muted-foreground">{type}</p>
      </div>
      <div className="flex flex-col gap-4 overflow-y-auto p-4">{children}</div>
    </aside>
  );
}

function StepFrame({ step }: { step: StepFixture }) {
  const failed = step.status === "failed" && step.error != null;
  return (
    <PanelShell
      title={step.label}
      type={step.type}
      status={step.status}
      label={step.label}
      className="h-[46rem]"
    >
      <Section label="Duration">
        <p className="font-mono text-xs text-foreground">
          {formatDuration(step.durationMs)}
        </p>
      </Section>
      <Section label="Input" copyValue={JSON.stringify(step.input, null, 2)}>
        <ShapeSummary value={step.input} label="Input" rootPath="" />
      </Section>
      {failed && (
        <Section label="Error" copyValue={JSON.stringify(step.error, null, 2)}>
          <ShapeSummary value={step.error} label="Error" />
        </Section>
      )}
      <Section label="Output" copyValue={JSON.stringify(step.output, null, 2)}>
        <ShapeSummary
          value={step.output}
          label="Output"
          rootPath={stepOutputPath(step.id)}
        />
      </Section>
    </PanelShell>
  );
}

function TriggerFrame() {
  return (
    <aside
      aria-label="Trigger payload"
      className="flex h-[46rem] w-80 shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-background"
    >
      <div className="border-b border-border px-4 py-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Trigger
        </p>
      </div>
      <div className="flex flex-col gap-3 overflow-y-auto p-4">
        <ShapeSummary
          value={triggerPayload}
          label="Trigger payload"
          rootPath="trigger"
        />
      </div>
    </aside>
  );
}

function Section({
  label,
  copyValue,
  children,
}: {
  label: string;
  copyValue?: string;
  children: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const handleCopy = useCallback(() => {
    if (copyValue == null) return;
    navigator.clipboard.writeText(copyValue);
    setCopied(true);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), 2000);
  }, [copyValue]);

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          {label}
        </h3>
        {copyValue != null && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 shrink-0"
                onClick={handleCopy}
                aria-label={`Copy ${label}`}
              >
                <HugeiconsIcon
                  icon={copied ? CheckmarkCircle01Icon : Copy01Icon}
                  size={12}
                />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Copy {label}</TooltipContent>
          </Tooltip>
        )}
      </div>
      {children}
    </div>
  );
}
