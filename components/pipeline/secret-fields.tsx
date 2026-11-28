"use client";

import Link from "next/link";
import useSWR from "swr";
import { HugeiconsIcon } from "@hugeicons/react";
import { SquareLockPasswordIcon } from "@hugeicons/core-free-icons";
import { fetcher } from "@/lib/fetcher";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "./config-fields";

export function SecretMenu({
  label,
  onPick,
}: {
  label: string;
  onPick: (reference: string) => void;
}) {
  const { data, error } = useSWR<{ secrets: { name: string }[] }>(
    "/api/secrets",
    fetcher,
  );
  // Guests can't list secrets, so there is nothing to offer them.
  if (error) return null;
  const names = data?.secrets.map((s) => s.name) ?? [];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title="Insert a secret"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <HugeiconsIcon icon={SquareLockPasswordIcon} size={14} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="text-xs">
          Insert a secret
        </DropdownMenuLabel>
        {names.map((name) => (
          <DropdownMenuItem
            key={name}
            onClick={() => onPick(`{{secrets.${name}}}`)}
          >
            <code className="text-xs">{name}</code>
          </DropdownMenuItem>
        ))}
        {data && names.length === 0 && (
          <DropdownMenuItem asChild>
            <Link href="/settings/secrets" className="text-xs">
              No secrets yet. Add one in Settings
            </Link>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function KeyValueRows({
  rows,
  onChange,
  itemLabel,
  namePlaceholder,
  valuePlaceholder,
}: {
  rows: Record<string, string>;
  onChange: (rows: Record<string, string>) => void;
  /** Names each row for screen readers and the add button, e.g. "header". */
  itemLabel: string;
  namePlaceholder: string;
  valuePlaceholder: string;
}) {
  const entries = Object.entries(rows);
  const rename = (from: string, to: string) =>
    onChange(
      Object.fromEntries(entries.map(([k, v]) => [k === from ? to : k, v])),
    );

  return (
    <div className="flex flex-col gap-1">
      {entries.map(([name, value], i) => (
        <div key={i} className="flex gap-1">
          <Input
            value={name}
            onChange={(v) => rename(name, v)}
            placeholder={namePlaceholder}
            ariaLabel={`${capitalize(itemLabel)} ${i + 1} name`}
          />
          <Input
            value={value}
            onChange={(v) => onChange({ ...rows, [name]: v })}
            placeholder={valuePlaceholder}
            ariaLabel={`${capitalize(itemLabel)} ${i + 1} value`}
          />
          <SecretMenu
            label={`Insert a secret into ${itemLabel} ${i + 1}`}
            onPick={(ref) => onChange({ ...rows, [name]: value + ref })}
          />
          <button
            type="button"
            aria-label={`Remove ${itemLabel} ${i + 1}`}
            onClick={() => {
              const next = { ...rows };
              delete next[name];
              onChange(next);
            }}
            className="shrink-0 rounded-md px-1.5 text-xs text-destructive hover:bg-destructive/10"
          >
            ×
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange({ ...rows, "": "" })}
        disabled={"" in rows}
        className="h-7 rounded-md border border-dashed border-border text-xs text-muted-foreground hover:border-foreground hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
      >
        + Add {itemLabel}
      </button>
    </div>
  );
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
