"use client";

import { useId, useMemo, useState } from "react";
import {
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemIndicator,
  TreeItemLabel,
  type TreeItemData,
} from "@ui-sdk/react/tree";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowRight01Icon,
  Copy01Icon,
  Link01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { cn } from "@/lib/utils";
import { appendPath } from "@/components/json-viewer/dot-path";
import {
  childrenOf,
  clipboardText,
  clipString,
  CopyAnnouncer,
  CopyValueButton,
  countLabel,
  isContainer,
  isLongString,
  previewOf,
  ScalarValue,
  sizeOf,
  startsExpanded,
  useCopy,
  type JsonContainer,
} from "@/components/json-viewer/json-value";

export interface UiSdkJsonTreeProps {
  value: unknown;
  label: string;
  // The dot-path of `value`, like `steps.judge`, or "" when its keys are
  // already full paths (a step input). Leave it out to hide path copying.
  rootPath?: string;
  defaultDepth?: number;
  className?: string;
}

interface JsonItem extends TreeItemData {
  children?: JsonItem[];
  key: string;
  isIndex: boolean;
  json: unknown;
  path: string;
  // The child row that shows all of a long string.
  fullText?: boolean;
}

const FULL_TEXT = "#text";

function buildItems(
  container: JsonContainer,
  base: string,
  level: number,
  depth: number,
  expanded: string[],
): JsonItem[] {
  const siblings = {
    size: sizeOf(container),
    isArray: Array.isArray(container),
  };
  return childrenOf(container).map(([segment, json]) => {
    const path = appendPath(base, segment);
    const item: JsonItem = {
      value: path,
      label: String(segment),
      key: String(segment),
      isIndex: typeof segment === "number",
      json,
      path,
    };
    if (isContainer(json) && sizeOf(json) > 0) {
      if (startsExpanded({ value: json, level, depth, siblings }))
        expanded.push(path);
      item.children = buildItems(json, path, level + 1, depth, expanded);
    } else if (isLongString(json)) {
      item.children = [
        {
          value: path + FULL_TEXT,
          label: String(segment),
          key: String(segment),
          isIndex: false,
          json,
          path,
          fullText: true,
        },
      ];
    }
    return item;
  });
}

function indexItems(items: JsonItem[], into = new Map<string, JsonItem>()) {
  for (const item of items) {
    into.set(item.value, item);
    if (item.children) indexItems(item.children, into);
  }
  return into;
}

function hasTextSelection() {
  return (window.getSelection()?.toString() ?? "") !== "";
}

export function UiSdkJsonTree({
  value,
  label,
  rootPath,
  defaultDepth = 2,
  className,
}: UiSdkJsonTreeProps) {
  const pathsEnabled = rootPath !== undefined;
  const base = rootPath ?? "";
  const { copy, copied } = useCopy();
  const hintId = useId();
  const { items, expanded, byValue } = useMemo(() => {
    const expanded: string[] = [];
    const items = isContainer(value)
      ? buildItems(value, base, 1, defaultDepth, expanded)
      : [];
    return { items, expanded, byValue: indexItems(items) };
  }, [value, base, defaultDepth]);
  const [selected, setSelected] = useState<string | null>(null);

  const current = selected ? byValue.get(selected) : undefined;
  const target = current
    ? { path: current.path, json: current.json, name: current.key }
    : { path: base, json: value, name: label };

  const copyPath = (path: string) =>
    copy(path, `path:${path}`, `Copied path ${path}`);
  const copyValue = (item: { path: string; json: unknown; name: string }) =>
    copy(
      clipboardText(item.json),
      `value:${item.path}`,
      `Copied the value of ${item.name}`,
    );

  if (items.length === 0) {
    return (
      <div
        className={cn(
          "rounded-md border border-border bg-muted/30 px-2 py-1 font-mono text-xs leading-5",
          className,
        )}
      >
        <p aria-label={label}>
          {isContainer(value) ? (
            <span className="text-muted-foreground">
              {Array.isArray(value) ? "[]" : "{}"} empty
            </span>
          ) : (
            <ScalarValue value={value} />
          )}
        </p>
      </div>
    );
  }

  const barPath = pathsEnabled ? target.path : "";
  const pathCopied = copied?.key === `path:${target.path}`;
  const valueCopied = copied?.key === `value:${target.path}`;

  return (
    <div
      className={cn(
        "rounded-md border border-border bg-muted/30 font-mono text-xs leading-5 text-foreground",
        className,
      )}
    >
      <Tree
        aria-label={label}
        aria-describedby={hintId}
        items={items}
        defaultExpanded={expanded}
        value={selected}
        onValueChange={setSelected}
        activation="automatic"
        expandOnPress={false}
        hiddenUntilFound
        onAction={(itemValue) => {
          const item = byValue.get(itemValue);
          if (!item) return;
          if (pathsEnabled) copyPath(item.path);
          else copyValue({ path: item.path, json: item.json, name: item.key });
        }}
        className="p-1 outline-none"
      >
        <Rows
          items={items}
          copiedKey={copied?.key}
          onCopyValue={(item) =>
            copyValue({ path: item.path, json: item.json, name: item.key })
          }
        />
      </Tree>
      <div className="flex items-start gap-1 border-t border-border px-2 py-1.5">
        <p
          id={hintId}
          className="min-w-0 flex-1 py-0.5 text-[11px] leading-4 break-all"
        >
          {barPath ? (
            <span className="text-foreground">{barPath}</span>
          ) : (
            <span className="font-sans text-muted-foreground">
              {pathsEnabled
                ? "Pick a row, then press Enter to copy its path."
                : "Pick a row, then press Enter to copy its value."}
            </span>
          )}
        </p>
        {barPath && (
          <BarButton
            label={`Copy path ${barPath}`}
            icon={pathCopied ? Tick02Icon : Link01Icon}
            done={pathCopied}
            onClick={() => copyPath(barPath)}
          />
        )}
        <BarButton
          label={`Copy the value of ${pathsEnabled && target.path ? target.path : target.name}`}
          icon={valueCopied ? Tick02Icon : Copy01Icon}
          done={valueCopied}
          onClick={() => copyValue(target)}
        />
      </div>
      <CopyAnnouncer copied={copied} />
    </div>
  );
}

function Rows({
  items,
  copiedKey,
  onCopyValue,
}: {
  items: JsonItem[];
  copiedKey: string | undefined;
  onCopyValue: (item: JsonItem) => void;
}) {
  return items.map((item) => (
    <TreeItem
      key={item.value}
      value={item.value}
      label={item.label}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        const copyKey =
          (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "c";
        if (copyKey && !hasTextSelection()) {
          event.preventDefault();
          onCopyValue(item);
        }
      }}
      className="outline-none [&:focus-visible>[data-row]]:ring-2 [&:focus-visible>[data-row]]:ring-ring [&[data-selected]>[data-row]]:bg-muted"
    >
      <div
        data-row=""
        className="group/row flex items-start gap-0.5 rounded-sm pr-0.5 hover:bg-muted"
      >
        {item.fullText ? (
          <TreeItemLabel className="block min-w-0 flex-1 py-0.5 pr-1 pl-[calc((var(--tree-level)-1)*0.875rem+1.25rem)] whitespace-pre-wrap break-words">
            <ScalarValue value={item.json} display={String(item.json)} />
          </TreeItemLabel>
        ) : (
          <TreeItemLabel className="flex min-w-0 flex-1 cursor-default items-baseline gap-1.5 py-0.5 pl-[calc((var(--tree-level)-1)*0.875rem)]">
            {(state) => (
              <>
                {item.children ? (
                  <TreeItemIndicator className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center self-center rounded-sm text-muted-foreground hover:text-foreground data-expanded:[&>svg]:rotate-90">
                    <HugeiconsIcon
                      icon={ArrowRight01Icon}
                      size={12}
                      aria-hidden="true"
                      className="transition-transform duration-100 motion-reduce:transition-none"
                    />
                  </TreeItemIndicator>
                ) : (
                  <span aria-hidden="true" className="w-4 shrink-0" />
                )}
                <span
                  className={cn(
                    "max-w-[60%] shrink-0 truncate",
                    item.isIndex ? "text-muted-foreground" : "text-foreground",
                  )}
                >
                  {item.key}
                </span>{" "}
                <RowValue item={item} expanded={state.expanded} />
              </>
            )}
          </TreeItemLabel>
        )}
        {!item.fullText && (
          <CopyValueButton
            tabIndex={-1}
            label={`Copy the value of ${item.path || item.key}`}
            copied={copiedKey === `value:${item.path}`}
            onCopy={() => onCopyValue(item)}
            className="opacity-0 group-hover/row:opacity-100"
          />
        )}
      </div>
      {item.children && (
        <TreeGroup>
          <Rows
            items={item.children}
            copiedKey={copiedKey}
            onCopyValue={onCopyValue}
          />
        </TreeGroup>
      )}
    </TreeItem>
  ));
}

function RowValue({ item, expanded }: { item: JsonItem; expanded: boolean }) {
  const { json } = item;
  if (isContainer(json)) {
    if (sizeOf(json) === 0)
      return (
        <span className="ml-auto shrink-0 text-muted-foreground">
          {Array.isArray(json) ? "[]" : "{}"}
        </span>
      );
    return (
      <span className="ml-auto flex min-w-0 items-baseline gap-1.5">
        {!expanded && (
          <span className="min-w-0 truncate text-muted-foreground">
            {previewOf(json, 32)}
          </span>
        )}
        <span className="shrink-0 font-sans text-[10px] font-medium text-muted-foreground">
          {countLabel(json)}
        </span>
      </span>
    );
  }
  if (isLongString(json)) {
    const clip = clipString(json, 40);
    return (
      <span className="ml-auto flex min-w-0 items-baseline gap-1">
        <ScalarValue
          value={json}
          display={`"${clip.text}…"`}
          className="min-w-0 truncate"
        />
        <span className="shrink-0 font-sans text-[10px] font-medium text-muted-foreground">
          +{clip.hidden}
        </span>
      </span>
    );
  }
  return (
    <ScalarValue value={json} className="ml-auto min-w-0 truncate text-right" />
  );
}

function BarButton({
  label,
  icon,
  done,
  onClick,
}: {
  label: string;
  icon: typeof Copy01Icon;
  done: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <HugeiconsIcon
        icon={icon}
        size={12}
        aria-hidden="true"
        className={done ? "text-pass" : undefined}
      />
    </button>
  );
}
