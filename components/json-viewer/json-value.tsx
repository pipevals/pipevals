"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { PathSegment } from "./dot-path";

export type JsonContainer = Record<string, unknown> | unknown[];

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isContainer(value: unknown): value is JsonContainer {
  return typeof value === "object" && value !== null;
}

export function childrenOf(value: JsonContainer, limit = Infinity): [PathSegment, unknown][] {
  return Array.isArray(value)
    ? value.slice(0, limit).map((child, index) => [index, child])
    : Object.entries(value).slice(0, limit);
}

export function sizeOf(value: JsonContainer): number {
  return Array.isArray(value) ? value.length : Object.keys(value).length;
}

export function countLabel(value: JsonContainer): string {
  const n = sizeOf(value);
  if (Array.isArray(value)) return n === 1 ? "1 item" : `${n} items`;
  return n === 1 ? "1 key" : `${n} keys`;
}

function previewScalar(value: unknown, max: number): string {
  if (typeof value === "string") {
    const clipped = value.length > max ? `${value.slice(0, max)}…` : value;
    return JSON.stringify(clipped);
  }
  if (Array.isArray(value)) return value.length === 0 ? "[]" : "[…]";
  if (isPlainObject(value)) return Object.keys(value).length ? "{…}" : "{}";
  return String(value);
}

export function previewOf(value: JsonContainer, budget = 48): string {
  const parts: string[] = [];
  let used = 0;
  for (const [key, child] of childrenOf(value, budget)) {
    const part = Array.isArray(value)
      ? previewScalar(child, 16)
      : `${key}: ${previewScalar(child, 16)}`;
    if (used + part.length > budget && parts.length > 0) {
      parts.push("…");
      break;
    }
    parts.push(part);
    used += part.length + 2;
  }
  const body = parts.join(", ");
  if (Array.isArray(value)) return body ? `[${body}]` : "[]";
  return body ? `{ ${body} }` : "{}";
}

// A JSON value as one line of text. Objects and arrays get a preview: String()
// throws when a key hides an object's own toString.
export function textOf(value: unknown): string {
  if (value == null) return "";
  return isContainer(value) ? previewOf(value) : String(value);
}

// Opens the root, then levels above `depth`, except large containers and
// the items of a long array, so big values start compact.
export function startsExpanded({
  value,
  level,
  depth,
  siblings,
}: {
  value: JsonContainer;
  level: number;
  depth: number;
  siblings?: { size: number; isArray: boolean };
}): boolean {
  if (level === 0) return true;
  if (level >= depth) return false;
  if (sizeOf(value) > 12) return false;
  if (siblings?.isArray && siblings.size > 3) return false;
  return true;
}

export const LONG_STRING = 96;

export function isLongString(value: unknown): value is string {
  return typeof value === "string" && (value.length > LONG_STRING || value.includes("\n"));
}

export function clipString(value: string, max = 72): { text: string; hidden: number } {
  const firstLine = value.split("\n", 1)[0];
  const cut = (firstLine.length > max ? firstLine.slice(0, max) : firstLine).trimEnd();
  return { text: cut, hidden: value.length - cut.length };
}

export function clipboardText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === undefined) return "undefined";
  return JSON.stringify(value, null, 2);
}

const tones = {
  string: "text-emerald-700 dark:text-emerald-300",
  number: "text-sky-700 dark:text-sky-300",
  boolean: "text-violet-700 dark:text-violet-300",
  empty: "italic text-muted-foreground",
};

export function toneOf(value: unknown): string {
  if (typeof value === "string") return tones.string;
  if (typeof value === "number" || typeof value === "bigint") return tones.number;
  if (typeof value === "boolean") return tones.boolean;
  return tones.empty;
}

export function ScalarValue({
  value,
  display,
  className,
}: {
  value: unknown;
  display?: string;
  className?: string;
}) {
  const text =
    display ??
    (typeof value === "string" ? `"${value}"` : value === undefined ? "undefined" : String(value));
  return (
    <span data-type={typeOf(value)} className={cn(toneOf(value), className)}>
      {text}
    </span>
  );
}

export function typeOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

export interface CopyState {
  key: string;
  message: string;
}

export function useCopy() {
  const [copied, setCopied] = useState<CopyState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = useCallback(async (text: string, key: string, message: string) => {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(text);
      setCopied({ key, message });
    } catch {
      setCopied({
        key: "",
        message: "Couldn't copy. Select the text and copy it instead.",
      });
    }
    timer.current = setTimeout(() => setCopied(null), 1600);
  }, []);

  return { copy, copied };
}

export function CopyAnnouncer({ copied }: { copied: CopyState | null }) {
  return (
    <span role="status" className="sr-only">
      {copied?.message ?? ""}
    </span>
  );
}

export function PathKey({
  label,
  path,
  copied,
  onCopy,
  className,
}: {
  label: string;
  path: string;
  copied: boolean;
  onCopy: () => void;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onCopy}
          aria-label={`Copy path ${path}`}
          className={cn(
            "rounded-sm outline-none hover:underline hover:decoration-muted-foreground/60 hover:underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring",
            className,
          )}
        >
          {label}
          {copied && (
            <HugeiconsIcon
              icon={Tick02Icon}
              size={11}
              aria-hidden="true"
              className="ml-0.5 inline align-[-1px] text-pass"
            />
          )}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-72 font-mono text-[11px] break-all">
        {copied ? "Copied " : "Copy "}
        {path}
      </TooltipContent>
    </Tooltip>
  );
}

export function CopyValueButton({
  label,
  copied,
  onCopy,
  className,
  tabIndex,
}: {
  label: string;
  copied: boolean;
  onCopy: () => void;
  className?: string;
  tabIndex?: number;
}) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onCopy();
      }}
      tabIndex={tabIndex}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <HugeiconsIcon
        icon={copied ? Tick02Icon : Copy01Icon}
        size={12}
        aria-hidden="true"
        className={copied ? "text-pass" : undefined}
      />
    </button>
  );
}
