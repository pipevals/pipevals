"use client";

import { useState, type ReactNode } from "react";

// A stored value can have hundreds of thousands of entries, and a page that
// draws them all stops answering. So it draws a part, and more with each click.
const PARTS = {
  entry: { first: 200, more: 1_000, one: "entry", many: "entries" },
  character: { first: 50_000, more: 50_000, one: "character", many: "characters" },
};

export const FIRST_ENTRIES = PARTS.entry.first;
export const FIRST_CHARACTERS = PARTS.character.first;

export const count = (n: number) => n.toLocaleString("en-US");

/** How many of `total` to draw, and the button for the next ones while some are left. */
export function useShown(
  total: number,
  unit: keyof typeof PARTS,
): { shown: number; more: ReactNode } {
  const part = PARTS[unit];
  const [clicks, setClicks] = useState(0);
  const shown = Math.min(total, part.first + clicks * part.more);
  const next = Math.min(total - shown, part.more);

  return {
    shown,
    more: next > 0 && (
      <button
        type="button"
        onClick={() => setClicks((n) => n + 1)}
        className="my-1 ml-1 rounded-sm px-1 text-left font-sans text-[11px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        {`Show ${count(next)} more ${next === 1 ? part.one : part.many} (${count(shown)} of ${count(total)} shown)`}
      </button>
    ),
  };
}
