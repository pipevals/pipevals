"use client";

import { useId, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { cn } from "@/lib/utils";
import { appendPath, type PathSegment } from "./dot-path";
import {
  childrenOf,
  clipboardText,
  CopyAnnouncer,
  CopyValueButton,
  countLabel,
  isContainer,
  isLongString,
  PathKey,
  previewOf,
  ScalarValue,
  sizeOf,
  startsExpanded,
  clipString,
  useCopy,
  type CopyState,
  type JsonContainer,
} from "./json-value";

export interface JsonTreeProps {
  value: unknown;
  label: string;
  // The dot-path of `value`, like `steps.judge`, or "" when its keys are
  // already full paths (a step input). Leave it out to hide path copying.
  rootPath?: string;
  defaultDepth?: number;
  className?: string;
}

interface TreeContext {
  pathsEnabled: boolean;
  defaultDepth: number;
  copied: CopyState | null;
  copy: (text: string, key: string, message: string) => void;
}

export function JsonTree({
  value,
  label,
  rootPath,
  defaultDepth = 2,
  className,
}: JsonTreeProps) {
  const { copy, copied } = useCopy();
  const ctx: TreeContext = {
    pathsEnabled: rootPath !== undefined,
    defaultDepth,
    copied,
    copy,
  };
  const base = rootPath ?? "";

  return (
    <div
      className={cn(
        "rounded-md border border-border bg-muted/30 py-1 pr-1 pl-0.5 font-mono text-xs leading-5 text-foreground",
        className,
      )}
    >
      {isContainer(value) && sizeOf(value) > 0 ? (
        <ul aria-label={label}>
          {childrenOf(value).map(([segment, child]) => (
            <JsonNode
              key={String(segment)}
              segment={segment}
              value={child}
              path={appendPath(base, segment)}
              level={1}
              siblings={{
                size: sizeOf(value),
                isArray: Array.isArray(value),
              }}
              ctx={ctx}
            />
          ))}
        </ul>
      ) : (
        <p aria-label={label} className="px-1.5">
          <RootScalar value={value} />
        </p>
      )}
      <CopyAnnouncer copied={copied} />
    </div>
  );
}

function RootScalar({ value }: { value: unknown }) {
  if (Array.isArray(value))
    return <span className="text-muted-foreground">[] empty</span>;
  if (isContainer(value))
    return <span className="text-muted-foreground">{"{}"} empty</span>;
  if (isLongString(value)) return <LongString value={value} name="value" />;
  return <ScalarValue value={value} />;
}

function JsonNode({
  segment,
  value,
  path,
  level,
  siblings,
  ctx,
}: {
  segment: PathSegment;
  value: unknown;
  path: string;
  level: number;
  siblings: { size: number; isArray: boolean };
  ctx: TreeContext;
}) {
  const branch = isContainer(value) && sizeOf(value) > 0;
  const [open, setOpen] = useState(
    () =>
      branch &&
      startsExpanded({
        value: value as JsonContainer,
        level,
        depth: ctx.defaultDepth,
        siblings,
      }),
  );
  const groupId = useId();
  const isIndex = typeof segment === "number";
  const keyText = String(segment);
  const name = isIndex ? `item ${segment}` : keyText;
  const keyClass = isIndex ? "text-muted-foreground" : "text-foreground";

  const copyPath = () => ctx.copy(path, `path:${path}`, `Copied path ${path}`);
  const copyValue = () =>
    ctx.copy(
      clipboardText(value),
      `value:${path}`,
      `Copied the value of ${name}`,
    );

  return (
    <li>
      <div className="group/row flex min-w-0 items-start gap-0.5 rounded-sm pr-0.5 hover:bg-muted focus-within:bg-muted">
        {branch ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? groupId : undefined}
            aria-label={name}
            onClick={() => setOpen((o) => !o)}
            className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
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
          </button>
        ) : (
          <span aria-hidden="true" className="w-4 shrink-0" />
        )}
        <span
          className={cn(
            "min-w-0 flex-1",
            isContainer(value)
              ? "flex items-center gap-1 whitespace-nowrap"
              : "break-words",
          )}
        >
          {ctx.pathsEnabled ? (
            <PathKey
              label={keyText}
              path={path}
              copied={ctx.copied?.key === `path:${path}`}
              onCopy={copyPath}
              className={cn(
                keyClass,
                isContainer(value) && "max-w-[75%] shrink-0 truncate",
              )}
            />
          ) : (
            <span
              className={cn(
                keyClass,
                isContainer(value) && "max-w-[75%] shrink-0 truncate",
              )}
            >
              {keyText}
            </span>
          )}
          <span
            className={cn(
              "text-muted-foreground",
              isContainer(value) && "-ml-1",
            )}
          >
            :{" "}
          </span>
          <NodeValue
            value={value}
            open={open}
            name={name}
            onToggle={() => setOpen((o) => !o)}
          />
        </span>
        <CopyValueButton
          label={`Copy the value of ${ctx.pathsEnabled ? path : name}`}
          copied={ctx.copied?.key === `value:${path}`}
          onCopy={copyValue}
          className="opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100"
        />
      </div>
      {branch && open && (
        <ul id={groupId} className="ml-2 border-l border-border pl-1.5">
          {childrenOf(value as JsonContainer).map(([childSegment, child]) => (
            <JsonNode
              key={String(childSegment)}
              segment={childSegment}
              value={child}
              path={appendPath(path, childSegment)}
              level={level + 1}
              siblings={{
                size: sizeOf(value as JsonContainer),
                isArray: Array.isArray(value),
              }}
              ctx={ctx}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function NodeValue({
  value,
  open,
  name,
  onToggle,
}: {
  value: unknown;
  open: boolean;
  name: string;
  onToggle: () => void;
}) {
  if (isContainer(value)) {
    if (sizeOf(value) === 0)
      return (
        <span className="text-muted-foreground">
          {Array.isArray(value) ? "[]" : "{}"}
        </span>
      );
    return (
      <>
        <CountBadge>{countLabel(value)}</CountBadge>
        {!open && (
          // Mouse shortcut for the disclosure button at the start of the row.
          <span
            onClick={onToggle}
            className="min-w-0 flex-1 cursor-pointer truncate text-muted-foreground"
          >
            {previewOf(value)}
          </span>
        )}
      </>
    );
  }
  if (isLongString(value)) return <LongString value={value} name={name} />;
  return <ScalarValue value={value} />;
}

function CountBadge({ children }: { children: React.ReactNode }) {
  return (
    <span className="shrink-0 rounded-sm bg-muted px-1 py-px font-sans text-[10px] font-medium text-muted-foreground group-hover/row:bg-background group-focus-within/row:bg-background">
      {children}
    </span>
  );
}

function LongString({ value, name }: { value: string; name: string }) {
  const [full, setFull] = useState(false);
  const clip = clipString(value);

  return (
    <>
      <ScalarValue
        value={value}
        display={full ? `"${value}"` : `"${clip.text}…"`}
        className={full ? "whitespace-pre-wrap" : undefined}
      />
      <button
        type="button"
        aria-expanded={full}
        onClick={() => setFull((f) => !f)}
        className="ml-1 rounded-sm px-1 font-sans text-[10px] font-medium text-muted-foreground outline-none hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="sr-only">{`${name}:`}</span>{" "}
        {full ? "Show less" : `+${clip.hidden} chars`}
      </button>
    </>
  );
}
