"use client";

import { useId, useState } from "react";
import {
  DEFAULT_SANDBOX_TIMEOUT_MS,
  MAX_SANDBOX_TIMEOUT_MS,
  SANDBOX_TEMPLATES,
} from "@/lib/pipeline/sandbox-limits";
import type { SandboxConfig } from "@/lib/pipeline/types";
import { Input, Label, Select, Textarea } from "./config-fields";
import { KeyValueRows } from "./secret-fields";

const RUNTIMES = [
  { value: "node", label: "Node.js 24" },
  { value: "python", label: "Python 3.13" },
];

/** Untouched code is empty or one of the templates, so switching runtime may replace it. */
function isUntouched(code: string): boolean {
  const trimmed = code.trim();
  return (
    !trimmed ||
    Object.values(SANDBOX_TEMPLATES).some((t) => t.trim() === trimmed)
  );
}

export function SandboxFields({
  config,
  onUpdate,
}: {
  config: SandboxConfig;
  onUpdate: (c: Partial<SandboxConfig>) => void;
}) {
  const id = useId();
  const [domainsDraft, setDomainsDraft] = useState<string | null>(null);
  const domains = domainsDraft ?? (config.allowDomains ?? []).join("\n");

  return (
    <>
      <p className="rounded-md border border-border bg-muted/40 px-2 py-1.5 text-[11px] text-muted-foreground">
        Each run of this step starts a billable Vercel Sandbox.
      </p>

      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-runtime`}>Runtime</Label>
        <Select
          id={`${id}-runtime`}
          value={config.runtime}
          options={RUNTIMES}
          onChange={(v) => {
            const runtime = v as SandboxConfig["runtime"];
            onUpdate(
              isUntouched(config.code)
                ? { runtime, code: SANDBOX_TEMPLATES[runtime] }
                : { runtime },
            );
          }}
        />
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-code`}>Code</Label>
        <Textarea
          id={`${id}-code`}
          value={config.code}
          onChange={(v) => onUpdate({ code: v })}
          rows={10}
          className="overflow-x-auto whitespace-pre font-mono"
          describedBy={`${id}-code-help`}
        />
        <p id={`${id}-code-help`} className="text-[11px] text-muted-foreground">
          {config.runtime === "python"
            ? "Define main(input), sync or async. Its return value is the step's output."
            : "Export a default function, sync or async. Its return value is the step's output."}
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-timeout`}>Timeout (seconds)</Label>
        <Input
          id={`${id}-timeout`}
          type="number"
          min={1}
          max={MAX_SANDBOX_TIMEOUT_MS / 1000}
          value={(config.timeout ?? DEFAULT_SANDBOX_TIMEOUT_MS) / 1000}
          onChange={(v) => {
            const seconds = Number(v);
            if (!Number.isFinite(seconds) || seconds <= 0) return;
            onUpdate({
              timeout: Math.min(
                Math.round(seconds * 1000),
                MAX_SANDBOX_TIMEOUT_MS,
              ),
            });
          }}
        />
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-domains`}>Allowed domains</Label>
        <Textarea
          id={`${id}-domains`}
          value={domains}
          rows={2}
          placeholder="api.example.com"
          describedBy={`${id}-domains-help`}
          onChange={(v) => {
            setDomainsDraft(v);
            onUpdate({
              allowDomains: v
                .split(/[\s,]+/)
                .map((d) => d.trim())
                .filter(Boolean),
            });
          }}
        />
        <p
          id={`${id}-domains-help`}
          className="text-[11px] text-muted-foreground"
        >
          One per line. Without any, the code has no network access.
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <Label>Environment variables</Label>
        <KeyValueRows
          rows={config.env ?? {}}
          onChange={(env) => onUpdate({ env })}
          itemLabel="variable"
          namePlaceholder="API_KEY"
          valuePlaceholder="{{secrets.API_KEY}}"
        />
      </div>
    </>
  );
}
