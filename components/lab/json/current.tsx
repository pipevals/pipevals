"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

// Copies of today's markup in components/pipeline/result-panel.tsx and
// task-display-data.tsx, kept apart so the real panels stay untouched.

export function CurrentJsonBlock({ data }: { data: unknown }) {
  if (data == null) {
    return (
      <span className="text-[11px] italic text-muted-foreground">null</span>
    );
  }

  return (
    <pre className="max-h-48 overflow-auto rounded-md border border-border bg-muted/50 p-2 text-[11px] leading-relaxed text-foreground">
      {JSON.stringify(data, null, 2)}
    </pre>
  );
}

export function CurrentErrorBlock({ error }: { error: unknown }) {
  return (
    <div className="rounded-md border border-red-500/30 bg-red-500/5 p-2">
      <pre className="max-h-32 overflow-auto text-[11px] leading-relaxed text-red-600 dark:text-red-400">
        {JSON.stringify(error, null, 2)}
      </pre>
    </div>
  );
}

export function CurrentJsonViewer({ data }: { data: unknown }) {
  const [expanded, setExpanded] = useState(false);
  const json = JSON.stringify(data, null, 2);
  const lines = json.split("\n");
  const preview = lines.length > 5 && !expanded;

  return (
    <div className="relative">
      <pre
        className={cn(
          "overflow-x-auto rounded border border-border bg-muted/50 p-3 font-mono text-xs text-foreground",
          preview && "max-h-[120px] overflow-hidden",
        )}
      >
        {preview ? lines.slice(0, 5).join("\n") + "\n..." : json}
      </pre>
      {lines.length > 5 && (
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="mt-1 text-[10px] font-medium text-muted-foreground hover:text-foreground"
        >
          {expanded ? "Collapse" : `Show all (${lines.length} lines)`}
        </button>
      )}
    </div>
  );
}

export function CurrentDisplayValue({ value }: { value: unknown }) {
  if (typeof value === "string") {
    return (
      <div className="whitespace-pre-wrap rounded border border-border bg-background p-4 text-sm leading-relaxed text-foreground">
        {value}
      </div>
    );
  }
  return <CurrentJsonViewer data={value} />;
}
