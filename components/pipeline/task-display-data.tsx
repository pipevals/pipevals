"use client";

import { ShapeSummary } from "@/components/json-viewer/shape-summary";

function DisplayEntry({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <ShapeSummary value={value} label={label} clampText={false} />
    </div>
  );
}

export function TaskDisplayData({
  displayData,
}: {
  displayData: Record<string, unknown>;
}) {
  const entries = Object.entries(displayData);

  if (entries.length === 0) {
    return (
      <div className="p-6 text-xs text-muted-foreground">
        No display data configured for this review step.
      </div>
    );
  }

  // Side-by-side for exactly 2 entries
  if (entries.length === 2) {
    return (
      <div className="grid grid-cols-2 gap-0">
        {entries.map(([label, value]) => (
          <div
            key={label}
            className="border-b border-border p-6 first:border-r"
          >
            <DisplayEntry label={label} value={value} />
          </div>
        ))}
      </div>
    );
  }

  // Stacked for 1 or 3+ entries
  return (
    <div className="flex flex-col gap-0">
      {entries.map(([label, value]) => (
        <div key={label} className="border-b border-border p-6">
          <DisplayEntry label={label} value={value} />
        </div>
      ))}
    </div>
  );
}
