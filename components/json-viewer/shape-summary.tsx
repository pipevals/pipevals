"use client";

import { Fragment, useId, useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, Link01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { Toggle } from "@/components/ui/toggle";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import { formatPath, type PathSegment } from "./dot-path";
import { JsonTree } from "./json-tree";
import {
  CopyAnnouncer,
  isContainer,
  isPlainObject,
  PathKey,
  useCopy,
  type CopyState,
} from "./json-value";
import { count, FIRST_CHARACTERS, FIRST_ENTRIES, useShown } from "./show-more";

export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  inputTokenDetails?: { cacheReadTokens?: number };
  outputTokenDetails?: { reasoningTokens?: number };
}

export interface Review {
  reviewerId?: string;
  reviewerIndex?: number;
  scores?: Record<string, unknown>;
}

export type Shape =
  | { kind: "text"; text: string }
  | { kind: "ai-text"; text: string; usage: TokenUsage; latencyMs?: number }
  | {
      kind: "ai-object";
      object: unknown;
      usage: TokenUsage;
      latencyMs?: number;
    }
  | { kind: "api-request"; status: number; body: unknown }
  | { kind: "metrics"; metrics: Record<string, unknown> }
  | {
      kind: "human-review";
      reviews: Review[];
      scores: Record<string, unknown>;
    }
  | { kind: "condition"; branch: string }
  | {
      kind: "error";
      name: string;
      message: string;
      stack?: string;
      details: Record<string, unknown>;
    }
  | { kind: "unknown" };

function keysWithin(value: Record<string, unknown>, allowed: string[]) {
  return Object.keys(value).every((key) => allowed.includes(key));
}

const optionalNumber = (value: unknown) => value === undefined || typeof value === "number";

// Scores and metrics show as text, and a nested value may not convert to any.
function isScalarRecord(value: unknown): value is Record<string, unknown> {
  return isPlainObject(value) && !Object.values(value).some(isContainer);
}

function isReview(value: unknown): value is Review {
  return (
    isPlainObject(value) &&
    (value.reviewerId === undefined || typeof value.reviewerId === "string") &&
    optionalNumber(value.reviewerIndex) &&
    (value.scores === undefined || isScalarRecord(value.scores))
  );
}

/** How many entries a summary shows for a record, with those of its lists and objects. */
function rowsIn(record: Record<string, unknown>): number {
  let rows = 0;
  for (const value of Object.values(record)) {
    rows += 1;
    if (Array.isArray(value)) rows += Math.min(value.length, FIRST_ENTRIES);
    else if (isPlainObject(value)) rows += Object.keys(value).length;
  }
  return rows;
}

const MAX_ROWS = 2_000;

// A summary draws its whole value at once. What is too much for that shows as
// the tree, which draws a part.
function fitsSummary(shape: Shape): boolean {
  switch (shape.kind) {
    case "ai-object": {
      if (!isPlainObject(shape.object)) return true;
      const texts = Object.values(shape.object).filter((value) => typeof value === "string");
      return rowsIn(shape.object) <= MAX_ROWS && texts.join("").length <= FIRST_CHARACTERS;
    }
    case "metrics":
      return rowsIn(shape.metrics) <= MAX_ROWS;
    case "human-review": {
      const records = [shape.scores, ...shape.reviews.map(({ scores }) => scores ?? {})];
      return shape.reviews.length + records.flatMap(Object.keys).length <= MAX_ROWS;
    }
    case "error":
      return shape.message.length + (shape.stack?.length ?? 0) <= FIRST_CHARACTERS;
    default:
      return true;
  }
}

export function detectShape(value: unknown): Shape {
  const shape = matchShape(value);
  return fitsSummary(shape) ? shape : { kind: "unknown" };
}

// A shape matches only when the object has no keys beyond it, so the summary
// never hides data. Errors are the exception: extra keys show as details.
function matchShape(value: unknown): Shape {
  if (typeof value === "string") return { kind: "text", text: value };
  if (!isPlainObject(value)) return { kind: "unknown" };
  const v = value;

  if (typeof v.name === "string" && typeof v.message === "string") {
    if (v.stack === undefined || typeof v.stack === "string") {
      const { name, message, stack, ...details } = v;
      return {
        kind: "error",
        name: name as string,
        message: message as string,
        stack: stack as string | undefined,
        details,
      };
    }
  }
  if (
    "object" in v &&
    isPlainObject(v.usage) &&
    optionalNumber(v.latencyMs) &&
    keysWithin(v, ["object", "usage", "latencyMs"])
  ) {
    return {
      kind: "ai-object",
      object: v.object,
      usage: v.usage as TokenUsage,
      latencyMs: v.latencyMs as number | undefined,
    };
  }
  if (
    typeof v.text === "string" &&
    isPlainObject(v.usage) &&
    optionalNumber(v.latencyMs) &&
    keysWithin(v, ["text", "usage", "latencyMs"])
  ) {
    return {
      kind: "ai-text",
      text: v.text,
      usage: v.usage as TokenUsage,
      latencyMs: v.latencyMs as number | undefined,
    };
  }
  if (
    typeof v.status === "number" &&
    Number.isInteger(v.status) &&
    "body" in v &&
    keysWithin(v, ["status", "body"])
  ) {
    return { kind: "api-request", status: v.status, body: v.body };
  }
  if (isScalarRecord(v.metrics) && keysWithin(v, ["metrics"])) {
    return { kind: "metrics", metrics: v.metrics };
  }
  if (
    Array.isArray(v.reviews) &&
    v.reviews.every(isReview) &&
    isScalarRecord(v.scores) &&
    keysWithin(v, ["reviews", "scores"])
  ) {
    return { kind: "human-review", reviews: v.reviews, scores: v.scores };
  }
  if (typeof v.branch === "string" && keysWithin(v, ["branch"])) {
    return { kind: "condition", branch: v.branch };
  }
  return { kind: "unknown" };
}

const shapeTitles: Record<Exclude<Shape["kind"], "unknown" | "text">, string> = {
  "ai-text": "Text response",
  "ai-object": "Structured output",
  "api-request": "HTTP response",
  metrics: "Metrics",
  "human-review": "Human review",
  condition: "Condition",
  error: "Error",
};

export interface ShapeSummaryProps {
  value: unknown;
  label: string;
  rootPath?: string;
  // Long text folds behind "Show all"; a reviewer who must read every word
  // turns this off.
  clampText?: boolean;
  className?: string;
}

interface Ctx {
  base: string | undefined;
  copied: CopyState | null;
  copy: (text: string, key: string, message: string) => void;
  clampText: boolean;
}

export function ShapeSummary({
  value,
  label,
  rootPath,
  clampText = true,
  className,
}: ShapeSummaryProps) {
  const [raw, setRaw] = useState(false);
  const { copy, copied } = useCopy();
  const shape = detectShape(value);
  const ctx: Ctx = { base: rootPath, copied, copy, clampText };

  if (value == null) {
    return (
      <p className={cn("text-xs text-muted-foreground", className)}>No {label.toLowerCase()}</p>
    );
  }
  if (shape.kind === "unknown") {
    return <JsonTree value={value} label={label} rootPath={rootPath} className={className} />;
  }
  if (shape.kind === "text") {
    return (
      <div className={cn("relative", className)}>
        <Prose text={shape.text} clamp={clampText} />
        <CopyAnnouncer copied={copied} />
      </div>
    );
  }

  return (
    <section
      aria-label={`${label}: ${shapeTitles[shape.kind]}`}
      className={cn("flex flex-col gap-2", className)}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] text-muted-foreground">{shapeTitles[shape.kind]}</p>
        <Toggle
          size="sm"
          variant="outline"
          pressed={raw}
          onPressedChange={setRaw}
          aria-label={`Raw ${label}`}
          className="h-5 px-1.5 text-[10px]"
        >
          Raw
        </Toggle>
      </div>
      {raw ? (
        <JsonTree value={value} label={label} rootPath={rootPath} />
      ) : (
        <ShapeView shape={shape} ctx={ctx} />
      )}
      <CopyAnnouncer copied={copied} />
    </section>
  );
}

function pathOf(ctx: Ctx, segments: PathSegment[]) {
  return ctx.base === undefined ? undefined : formatPath(ctx.base, segments);
}

function ShapeView({ shape, ctx }: { shape: Shape; ctx: Ctx }) {
  switch (shape.kind) {
    case "ai-text":
      return (
        <div className="flex flex-col gap-2">
          <div className="relative rounded-md border border-border bg-background px-3 py-2.5 pr-7">
            <Prose text={shape.text} clamp={ctx.clampText} />
            <CopyPathIcon ctx={ctx} segments={["text"]} />
          </div>
          <UsageChips usage={shape.usage} latencyMs={shape.latencyMs} ctx={ctx} />
        </div>
      );
    case "ai-object":
      return (
        <div className="flex flex-col gap-2">
          {isPlainObject(shape.object) ? (
            <FieldList record={shape.object} segments={["object"]} ctx={ctx} />
          ) : (
            <JsonTree value={shape.object} label="Object" rootPath={pathOf(ctx, ["object"])} />
          )}
          <UsageChips usage={shape.usage} latencyMs={shape.latencyMs} ctx={ctx} />
        </div>
      );
    case "api-request":
      return <ApiResponse status={shape.status} body={shape.body} ctx={ctx} />;
    case "metrics":
      return <MetricTable values={shape.metrics} segments={["metrics"]} ctx={ctx} />;
    case "human-review":
      return <HumanReview reviews={shape.reviews} scores={shape.scores} ctx={ctx} />;
    case "condition":
      return (
        <dl className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs">
          <dt>
            <FieldKey ctx={ctx} segments={["branch"]} label="Took the branch" />
          </dt>
          <dd>
            <Verdict value={shape.branch} className="text-sm" />
          </dd>
        </dl>
      );
    case "error":
      return <ErrorView error={shape} />;
    default:
      return null;
  }
}

function FieldKey({
  ctx,
  segments,
  label,
  className,
}: {
  ctx: Ctx;
  segments: PathSegment[];
  label: string;
  className?: string;
}) {
  const path = pathOf(ctx, segments);
  if (path === undefined)
    return <span className={cn("text-muted-foreground", className)}>{label}</span>;
  return (
    <PathKey
      label={label}
      path={path}
      copied={ctx.copied?.key === `path:${path}`}
      onCopy={() => ctx.copy(path, `path:${path}`, `Copied path ${path}`)}
      className={cn("text-muted-foreground hover:text-foreground", className)}
    />
  );
}

function CopyPathIcon({ ctx, segments }: { ctx: Ctx; segments: PathSegment[] }) {
  const path = pathOf(ctx, segments);
  if (path === undefined) return null;
  const done = ctx.copied?.key === `path:${path}`;
  return (
    <button
      type="button"
      aria-label={`Copy path ${path}`}
      title={`Copy path ${path}`}
      onClick={() => ctx.copy(path, `path:${path}`, `Copied path ${path}`)}
      className="absolute top-1.5 right-1.5 inline-flex size-5 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <HugeiconsIcon
        icon={done ? Tick02Icon : Link01Icon}
        size={12}
        aria-hidden="true"
        className={done ? "text-pass" : undefined}
      />
    </button>
  );
}

function formatNumber(value: number): string {
  if (Number.isInteger(value)) return value.toLocaleString("en-US");
  return String(Number(value.toFixed(4)));
}

const verdicts: Record<string, "pass" | "fail"> = {
  pass: "pass",
  passed: "pass",
  true: "pass",
  fail: "fail",
  failed: "fail",
  false: "fail",
};

function Verdict({ value, className }: { value: unknown; className?: string }) {
  const verdict = verdicts[String(value).toLowerCase()];
  const text = typeof value === "number" ? formatNumber(value) : String(value);
  return (
    <span
      className={cn(
        "font-mono font-medium tabular-nums",
        verdict === "pass" && "text-pass",
        verdict === "fail" && "text-destructive",
        !verdict && "text-foreground",
        className,
      )}
    >
      {text}
    </span>
  );
}

function isShortScalar(value: unknown) {
  if (typeof value === "string") return value.length <= 32 && !value.includes("\n");
  return typeof value === "number" || typeof value === "boolean" || value === null;
}

function isFlatRecord(value: unknown): value is Record<string, unknown> {
  return (
    isPlainObject(value) &&
    Object.keys(value).length > 0 &&
    Object.values(value).every(isShortScalar)
  );
}

function FieldList({
  record,
  segments,
  ctx,
}: {
  record: Record<string, unknown>;
  segments: PathSegment[];
  ctx: Ctx;
}) {
  return (
    <dl className="flex flex-col divide-y divide-border rounded-md border border-border bg-background text-xs">
      {Object.entries(record).map(([key, value]) => {
        const at = [...segments, key];
        if (isShortScalar(value)) {
          return (
            <div key={key} className="flex items-baseline justify-between gap-3 px-3 py-1.5">
              <dt>
                <FieldKey ctx={ctx} segments={at} label={key} />
              </dt>
              <dd className="min-w-0 truncate">
                <Verdict value={value} />
              </dd>
            </div>
          );
        }
        if (Array.isArray(value) && value.length === 0) {
          return (
            <div key={key} className="flex items-baseline justify-between gap-3 px-3 py-1.5">
              <dt>
                <FieldKey ctx={ctx} segments={at} label={key} />
              </dt>
              <dd className="text-muted-foreground">None</dd>
            </div>
          );
        }
        return (
          <div key={key} className="flex flex-col gap-1 px-3 py-2">
            <dt>
              <FieldKey ctx={ctx} segments={at} label={key} />
            </dt>
            <dd>
              {typeof value === "string" ? (
                <Prose text={value} clamp={ctx.clampText} />
              ) : isFlatRecord(value) ? (
                <MetricTable values={value} segments={at} ctx={ctx} nested />
              ) : (
                <JsonTree value={value} label={key} rootPath={pathOf(ctx, at)} defaultDepth={1} />
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function MetricTable({
  values,
  segments,
  ctx,
  nested = false,
}: {
  values: Record<string, unknown>;
  segments: PathSegment[];
  ctx: Ctx;
  nested?: boolean;
}) {
  return (
    <dl
      className={cn(
        "flex flex-col text-xs",
        !nested && "rounded-md border border-border bg-background px-3 py-1.5",
      )}
    >
      {Object.entries(values).map(([key, value]) => (
        <div key={key} className="flex items-center gap-3 py-1">
          <dt className="min-w-0 flex-1 truncate">
            <FieldKey ctx={ctx} segments={[...segments, key]} label={key} />
          </dt>
          {typeof value === "number" && value >= 0 && value <= 1 && !Number.isInteger(value) && (
            <span
              aria-hidden="true"
              className="h-1 w-12 shrink-0 overflow-hidden rounded-full bg-muted"
            >
              <span
                className="block h-full rounded-full bg-chart-3"
                style={{ width: `${value * 100}%` }}
              />
            </span>
          )}
          <dd className="shrink-0 text-right">
            {isShortScalar(value) ? (
              <Verdict value={value} />
            ) : (
              <span className="text-foreground">{String(value)}</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function UsageChips({
  usage,
  latencyMs,
  ctx,
}: {
  usage: TokenUsage;
  latencyMs?: number;
  ctx: Ctx;
}) {
  const chips: { label: string; value: string; at: PathSegment[] }[] = [];
  if (typeof usage.inputTokens === "number")
    chips.push({
      label: "In",
      value: formatNumber(usage.inputTokens),
      at: ["usage", "inputTokens"],
    });
  if (typeof usage.outputTokens === "number")
    chips.push({
      label: "Out",
      value: formatNumber(usage.outputTokens),
      at: ["usage", "outputTokens"],
    });
  const reasoning = usage.outputTokenDetails?.reasoningTokens;
  if (typeof reasoning === "number" && reasoning > 0)
    chips.push({
      label: "Reasoning",
      value: formatNumber(reasoning),
      at: ["usage", "outputTokenDetails", "reasoningTokens"],
    });
  const cached = usage.inputTokenDetails?.cacheReadTokens;
  if (typeof cached === "number" && cached > 0)
    chips.push({
      label: "Cached",
      value: formatNumber(cached),
      at: ["usage", "inputTokenDetails", "cacheReadTokens"],
    });
  if (typeof latencyMs === "number")
    chips.push({
      label: "Took",
      value: formatDuration(latencyMs),
      at: ["latencyMs"],
    });
  if (chips.length === 0) return null;

  return (
    <ul aria-label="Usage" className="flex flex-wrap gap-1">
      {chips.map((chip) => (
        <li key={chip.label}>
          <Chip ctx={ctx} {...chip} />
        </li>
      ))}
    </ul>
  );
}

function Chip({
  ctx,
  label,
  value,
  at,
}: {
  ctx: Ctx;
  label: string;
  value: string;
  at: PathSegment[];
}) {
  const path = pathOf(ctx, at);
  const body = (
    <>
      <span>{label}</span>
      <span className="font-mono text-foreground tabular-nums">{value}</span>
    </>
  );
  const chipClass =
    "inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground";
  if (path === undefined) return <span className={chipClass}>{body}</span>;
  const done = ctx.copied?.key === `path:${path}`;
  return (
    <button
      type="button"
      title={`Copy path ${path}`}
      onClick={() => ctx.copy(path, `path:${path}`, `Copied path ${path}`)}
      className={cn(
        chipClass,
        "outline-none hover:border-ring hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      {body}
      {done && (
        <HugeiconsIcon icon={Tick02Icon} size={10} aria-hidden="true" className="text-pass" />
      )}
      <span className="sr-only">{`, copy path ${path}`}</span>
    </button>
  );
}

const statusTexts: Record<number, string> = {
  200: "OK",
  201: "Created",
  202: "Accepted",
  204: "No Content",
  301: "Moved Permanently",
  302: "Found",
  304: "Not Modified",
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  422: "Unprocessable Content",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};

function ApiResponse({ status, body, ctx }: { status: number; body: unknown; ctx: Ctx }) {
  const tone =
    status >= 400
      ? "border-destructive/30 bg-destructive/10 text-destructive"
      : status >= 300
        ? "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300"
        : "border-pass/30 bg-pass/10 text-pass";
  return (
    <div className="flex flex-col gap-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <FieldKey ctx={ctx} segments={["status"]} label="status" />
        <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-medium", tone)}>
          <span className="font-mono tabular-nums">{status}</span> {statusTexts[status] ?? ""}
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <FieldKey ctx={ctx} segments={["body"]} label="body" className="self-start" />
        {typeof body === "string" ? (
          <pre className="max-h-48 overflow-auto rounded-md border border-border bg-muted/30 p-2 font-mono text-[11px] whitespace-pre-wrap">
            {body}
          </pre>
        ) : (
          <JsonTree value={body} label="Body" rootPath={pathOf(ctx, ["body"])} />
        )}
      </div>
    </div>
  );
}

function HumanReview({
  reviews,
  scores,
  ctx,
}: {
  reviews: Review[];
  scores: Record<string, unknown>;
  ctx: Ctx;
}) {
  return (
    <div className="flex flex-col gap-2 text-xs">
      <div className="rounded-md border border-border bg-background px-3 py-1.5">
        <p className="py-1 text-[11px] text-muted-foreground">
          Mean of {reviews.length} {reviews.length === 1 ? "review" : "reviews"}
        </p>
        <MetricTable values={scores} segments={["scores"]} ctx={ctx} nested />
      </div>
      <ol className="flex flex-col gap-1.5">
        {reviews.map((review, index) => {
          const entries = Object.entries(review.scores ?? {});
          const ratings = entries.filter(([, v]) => typeof v !== "string");
          const notes = entries.filter(([, v]) => typeof v === "string" && v.trim() !== "");
          return (
            <li
              key={review.reviewerId ?? index}
              className="flex flex-col gap-1.5 rounded-md border border-border px-3 py-2"
            >
              <p className="flex items-baseline justify-between gap-2">
                <span className="font-medium text-foreground">
                  Reviewer {(review.reviewerIndex ?? index) + 1}
                </span>
                {review.reviewerId && (
                  <span
                    title={review.reviewerId}
                    className="font-mono text-[10px] text-muted-foreground"
                  >
                    {review.reviewerId.slice(0, 8)}
                  </span>
                )}
              </p>
              {ratings.length > 0 && (
                <ul className="flex flex-wrap gap-1">
                  {ratings.map(([key, v]) => (
                    <li
                      key={key}
                      className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"
                    >
                      {key}
                      <Verdict value={v} />
                    </li>
                  ))}
                </ul>
              )}
              {notes.map(([key, v]) => (
                <blockquote
                  key={key}
                  className="border-l-2 border-border pl-2 text-[12px] leading-snug text-foreground"
                >
                  <span className="sr-only">{`${key}:`}</span> {String(v)}
                </blockquote>
              ))}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function messageWithPaths(message: string): ReactNode[] {
  return message.split(/("(?:steps|trigger)[^"]*")/g).map((part, i) =>
    i % 2 === 1 ? (
      <code
        key={i}
        className="rounded-sm bg-destructive/10 px-1 font-mono text-[11px] wrap-anywhere"
      >
        {part.slice(1, -1)}
      </code>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

function stackFrames(name: string, message: string, stack: string): string[] {
  const lines = stack
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines[0] === `${name}: ${message}` || lines[0]?.startsWith(`${name}:`)) lines.shift();
  return lines;
}

function ErrorView({ error }: { error: Extract<Shape, { kind: "error" }> }) {
  const [open, setOpen] = useState(false);
  const stackId = useId();
  const frames = error.stack ? stackFrames(error.name, error.message, error.stack) : [];
  const hasDetails = Object.keys(error.details).length > 0;

  return (
    <div className="flex flex-col gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs">
      <p className="font-mono text-[11px] font-medium text-destructive">{error.name}</p>
      <p className="text-[13px] leading-snug font-medium text-foreground">
        {messageWithPaths(error.message)}
      </p>
      {hasDetails && <JsonTree value={error.details} label="Error details" defaultDepth={1} />}
      {frames.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? stackId : undefined}
            onClick={() => setOpen((o) => !o)}
            className="inline-flex items-center gap-1 rounded-sm text-[11px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <HugeiconsIcon
              icon={ArrowRight01Icon}
              size={12}
              aria-hidden="true"
              className={cn(
                "transition-transform duration-100 motion-reduce:transition-none",
                open && "rotate-90",
              )}
            />
            Stack trace ({frames.length} {frames.length === 1 ? "frame" : "frames"})
          </button>
          {open && (
            <ol id={stackId} className="mt-1.5 flex flex-col gap-1 font-mono text-[11px] leading-4">
              {frames.map((frame, i) => (
                <StackFrame key={i} frame={frame} />
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}

function StackFrame({ frame }: { frame: string }) {
  const match = /^at (?:(.+?) \()?(.+?)\)?$/.exec(frame);
  const fn = match?.[1];
  const where = match?.[2] ?? frame;
  const vendor = where.includes("node_modules");
  return (
    <li className={cn("break-all", vendor && "opacity-60")}>
      {fn ? (
        <>
          <span className="text-foreground">{fn}</span>{" "}
          <span className="text-muted-foreground">{where}</span>
        </>
      ) : (
        <span className="text-muted-foreground">{where}</span>
      )}
    </li>
  );
}

type Block =
  | { type: "heading"; text: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "code"; text: string }
  | { type: "paragraph"; lines: string[] };

const HEADING = /^#{1,6}\s+([\s\S]*)$/;

export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.replace(/\r\n?|\u2028|\u2029/g, "\n").split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") {
      i++;
      continue;
    }
    if (line.trimStart().startsWith("```")) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith("```")) body.push(lines[i++]);
      i++;
      blocks.push({ type: "code", text: body.join("\n") });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ type: "heading", text: heading[1] });
      i++;
      continue;
    }
    const bullet = /^\s*(?:[-*]|\d+[.)])\s+/;
    if (bullet.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items: string[] = [];
      while (i < lines.length && bullet.test(lines[i])) items.push(lines[i++].replace(bullet, ""));
      blocks.push({ type: "list", ordered, items });
      continue;
    }
    // Taking the first line unconditionally keeps every pass moving, so no
    // input can stall the loop.
    const para: string[] = [lines[i++]];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !bullet.test(lines[i]) &&
      !lines[i].trimStart().startsWith("```") &&
      !HEADING.test(lines[i])
    )
      para.push(lines[i++]);
    blocks.push({ type: "paragraph", lines: para });
  }
  return blocks;
}

function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4)
      return (
        <strong key={i} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2)
      return (
        <code key={i} className="rounded-sm bg-muted px-1 font-mono text-[0.9em]">
          {part.slice(1, -1)}
        </code>
      );
    if (/^([*_]).+\1$/.test(part)) return <em key={i}>{part.slice(1, -1)}</em>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

const CLAMP_AT = 700;
// More than the folded text has room for.
const FOLDED_CHARACTERS = 4_000;

/** The first `length` characters of a text, without half an emoji at the end. */
function beginningOf(text: string, length: number): string {
  if (text.length <= length) return text;
  return text.slice(0, length).replace(/[\uD800-\uDBFF]$/, "");
}

function Prose({ text, clamp }: { text: string; clamp: boolean }) {
  const [full, setFull] = useState(false);
  const regionId = useId();
  const { shown, more } = useShown(text.length, "character");
  const long = clamp && text.length > CLAMP_AT;
  const folded = long && !full;
  const blocks = parseBlocks(beginningOf(text, folded ? FOLDED_CHARACTERS : shown));

  return (
    <div>
      <div
        id={regionId}
        className={cn(
          "flex flex-col gap-2 text-[13px] leading-relaxed text-foreground",
          folded &&
            "max-h-56 overflow-hidden [mask-image:linear-gradient(to_bottom,black_70%,transparent)]",
        )}
      >
        {blocks.map((block, i) => {
          switch (block.type) {
            case "heading":
              return (
                <p key={i} className="font-semibold">
                  <Inline text={block.text} />
                </p>
              );
            case "code":
              return (
                <pre
                  key={i}
                  className="overflow-x-auto rounded-md bg-muted p-2 font-mono text-[11px] leading-4"
                >
                  {block.text}
                </pre>
              );
            case "list": {
              const List = block.ordered ? "ol" : "ul";
              return (
                <List
                  key={i}
                  className={cn(
                    "flex flex-col gap-0.5 pl-4",
                    block.ordered ? "list-decimal" : "list-disc",
                  )}
                >
                  {block.items.map((item, j) => (
                    <li key={j}>
                      <Inline text={item} />
                    </li>
                  ))}
                </List>
              );
            }
            default:
              return (
                <p key={i}>
                  {block.lines.map((line, j) => (
                    <Fragment key={j}>
                      {j > 0 && <br />}
                      <Inline text={line} />
                    </Fragment>
                  ))}
                </p>
              );
          }
        })}
      </div>
      {!folded && more}
      {long && (
        <button
          type="button"
          aria-expanded={full}
          aria-controls={regionId}
          onClick={() => setFull((f) => !f)}
          className="mt-1 rounded-sm text-[11px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {full
            ? "Show less"
            : more
              ? `Show the first ${count(shown)} of ${count(text.length)} characters`
              : `Show all ${count(text.length)} characters`}
        </button>
      )}
    </div>
  );
}
