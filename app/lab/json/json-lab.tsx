"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { CheckmarkCircle01Icon, Copy01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { StatusBadge } from "@/components/pipeline/nodes/status-badge";
import {
  CurrentDisplayValue,
  CurrentErrorBlock,
  CurrentJsonBlock,
} from "@/components/lab/json/current";
import { JsonTree } from "@/components/json-viewer/json-tree";
import { UiSdkJsonTree } from "@/components/lab/json/ui-sdk-tree";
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

type VariantId = "a" | "b" | "c" | "d";

interface Shown {
  value: unknown;
  label: string;
  rootPath?: string;
  tone?: "error";
  // The review task's main panel rather than the 320px result panel.
  wide?: boolean;
}

const variants: {
  id: VariantId;
  name: string;
  note: string;
  render: (shown: Shown) => ReactNode;
}[] = [
  {
    id: "a",
    name: "Current",
    note: "Today's pretty-printed JSON, as the baseline.",
    render: ({ value, tone, wide }) =>
      tone === "error" ? (
        <CurrentErrorBlock error={value} />
      ) : wide ? (
        <CurrentDisplayValue value={value} />
      ) : (
        <CurrentJsonBlock data={value} />
      ),
  },
  {
    id: "b",
    name: "Collapsible tree",
    note: "Plain React and Radix. Click a key to copy its dot-path.",
    render: ({ value, label, rootPath, wide }) =>
      wide && typeof value === "string" ? (
        <CurrentDisplayValue value={value} />
      ) : (
        <JsonTree value={value} label={label} rootPath={rootPath} />
      ),
  },
  {
    id: "c",
    name: "ui-sdk tree",
    note: "One tab stop and arrow keys. Enter or a click copies the path.",
    render: ({ value, label, rootPath, wide }) =>
      wide && typeof value === "string" ? (
        <CurrentDisplayValue value={value} />
      ) : (
        <UiSdkJsonTree value={value} label={label} rootPath={rootPath} />
      ),
  },
  {
    id: "d",
    name: "Shape-aware summary",
    note: "Reads known step outputs as UI. Raw shows the tree.",
    render: ({ value, label, rootPath }) => (
      <ShapeSummary value={value} label={label} rootPath={rootPath} />
    ),
  },
];

const TRIGGER = "trigger";

const stepChoices = [
  { id: TRIGGER, label: "Trigger", failed: false },
  ...stepFixtures.map((s) => ({
    id: s.id,
    label: s.label,
    failed: s.status === "failed",
  })),
];

const reviewDisplayConfig = {
  Prompt: "trigger.prompt",
  Answer: "steps.generate",
  Metadata: "trigger.metadata",
};
const reviewDisplay = resolveDisplayData(
  reviewDisplayConfig,
  judgeInput as unknown as StepInput,
);

export function JsonLab() {
  const [stepId, setStepId] = useState(stepFixtures[1].id);
  const step = stepFixtures.find((s) => s.id === stepId);

  return (
    <div className="flex flex-col gap-12">
      <header className="flex max-w-2xl flex-col gap-1">
        <h1 className="text-lg font-semibold text-foreground">JSON viewer</h1>
        <p className="text-sm text-muted-foreground">
          Four ways to show step inputs, outputs and errors, on the same fixture
          run. Hover a key or a row to see its dot-path; copying it gives the
          text a step config expects.
        </p>
      </header>

      <section aria-labelledby="panel-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2
              id="panel-heading"
              className="text-sm font-semibold text-foreground"
            >
              Run viewer result panel
            </h2>
            <p className="text-xs text-muted-foreground">
              The 320px aside, with one step selected. Trigger is what it shows
              when no step is selected.
            </p>
          </div>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={stepId}
            onValueChange={(v) => v && setStepId(v)}
            aria-label="Step"
            className="flex-wrap"
          >
            {stepChoices.map((choice) => (
              <ToggleGroupItem
                key={choice.id}
                value={choice.id}
                className="h-7 px-2.5 text-xs"
              >
                {choice.failed && (
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-destructive"
                  />
                )}
                {choice.label}
                {choice.failed && <span className="sr-only">, failed</span>}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <VariantColumns>
          {(variant) =>
            step ? (
              <StepFrame key={step.id} step={step} variant={variant} />
            ) : (
              <TriggerFrame key={TRIGGER} variant={variant} />
            )
          }
        </VariantColumns>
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
            The wider main panel a reviewer reads. Each entry comes from the
            review step&apos;s display config:{" "}
            {Object.entries(reviewDisplayConfig).map(([label, path], i) => (
              <span key={label}>
                {i > 0 && ", "}
                {label} is <code className="font-mono">{path}</code>
              </span>
            ))}
            .
          </p>
        </div>
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          {variants.map((variant) => (
            <div key={variant.id} className="flex min-w-0 flex-col gap-2">
              <VariantHeading variant={variant} />
              <div className="overflow-hidden rounded-lg border border-border bg-background">
                {Object.entries(reviewDisplay).map(([label, value]) => (
                  <div
                    key={label}
                    className="border-b border-border p-6 last:border-b-0"
                  >
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {label}
                      </span>
                      {variant.render({
                        value,
                        label,
                        rootPath:
                          reviewDisplayConfig[
                            label as keyof typeof reviewDisplayConfig
                          ],
                        wide: true,
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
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
        <VariantColumns>
          {(variant) => (
            <PanelShell
              title="Load items"
              type="transform"
              status="completed"
              className="h-[34rem]"
              label={`${variant.name}: a large value`}
            >
              <Section
                label="Output"
                copyValue={JSON.stringify(datasetItems, null, 2)}
              >
                {variant.render({
                  value: datasetItems,
                  label: "Output",
                  rootPath: stepOutputPath("load_items"),
                })}
              </Section>
            </PanelShell>
          )}
        </VariantColumns>
      </section>
    </div>
  );
}

function VariantHeading({ variant }: { variant: (typeof variants)[number] }) {
  return (
    <div className="flex items-start gap-2">
      <span
        aria-hidden="true"
        className="mt-px inline-flex size-5 shrink-0 items-center justify-center rounded-md bg-foreground font-mono text-[11px] font-semibold text-background"
      >
        {variant.id.toUpperCase()}
      </span>
      <div className="min-w-0">
        <h3 className="text-sm font-medium text-foreground">
          <span className="sr-only">Variant {variant.id.toUpperCase()}: </span>
          {variant.name}
        </h3>
        <p className="text-xs text-muted-foreground">{variant.note}</p>
      </div>
    </div>
  );
}

function VariantColumns({
  children,
}: {
  children: (variant: (typeof variants)[number]) => ReactNode;
}) {
  return (
    <div className="overflow-x-auto pb-2">
      <div className="grid w-max grid-cols-[repeat(4,20rem)] gap-x-6 gap-y-2">
        {variants.map((variant) => (
          <div key={variant.id} className="row-span-2 grid grid-rows-subgrid">
            <VariantHeading variant={variant} />
            {children(variant)}
          </div>
        ))}
      </div>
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

function StepFrame({
  step,
  variant,
}: {
  step: StepFixture;
  variant: (typeof variants)[number];
}) {
  const failed = step.status === "failed" && step.error != null;
  return (
    <PanelShell
      title={step.label}
      type={step.type}
      status={step.status}
      label={`${variant.name}: ${step.label}`}
      className="h-[46rem]"
    >
      <Section label="Duration">
        <p className="font-mono text-xs text-foreground">
          {formatDuration(step.durationMs)}
        </p>
      </Section>
      <Section label="Input" copyValue={JSON.stringify(step.input, null, 2)}>
        {variant.render({ value: step.input, label: "Input", rootPath: "" })}
      </Section>
      {failed && (
        <Section label="Error" copyValue={JSON.stringify(step.error, null, 2)}>
          {variant.render({ value: step.error, label: "Error", tone: "error" })}
        </Section>
      )}
      <Section label="Output" copyValue={JSON.stringify(step.output, null, 2)}>
        {variant.render({
          value: step.output,
          label: "Output",
          rootPath: stepOutputPath(step.id),
        })}
      </Section>
    </PanelShell>
  );
}

function TriggerFrame({ variant }: { variant: (typeof variants)[number] }) {
  return (
    <aside
      aria-label={`${variant.name}: trigger payload`}
      className="flex h-[46rem] w-80 shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-background"
    >
      <div className="border-b border-border px-4 py-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Trigger
        </p>
      </div>
      <div className="flex flex-col gap-3 overflow-y-auto p-4">
        {variant.render({
          value: triggerPayload,
          label: "Trigger payload",
          rootPath: "trigger",
        })}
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
        <h4 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          {label}
        </h4>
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
