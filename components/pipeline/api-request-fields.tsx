"use client";

import { useId, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { HugeiconsIcon } from "@hugeicons/react";
import { SquareLockPasswordIcon } from "@hugeicons/core-free-icons";
import { fetcher } from "@/lib/fetcher";
import {
  DEFAULT_TIMEOUT_MS,
  MAX_TIMEOUT_MS,
} from "@/lib/pipeline/api-request-limits";
import type { ApiRequestConfig } from "@/lib/pipeline/types";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, Input, Label, Select, Textarea } from "./config-fields";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

function SecretMenu({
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

function HeaderRows({
  headers,
  onChange,
}: {
  headers: Record<string, string>;
  onChange: (headers: Record<string, string>) => void;
}) {
  const entries = Object.entries(headers);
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
            placeholder="Authorization"
            ariaLabel={`Header ${i + 1} name`}
          />
          <Input
            value={value}
            onChange={(v) => onChange({ ...headers, [name]: v })}
            placeholder="Bearer {{secrets.API_KEY}}"
            ariaLabel={`Header ${i + 1} value`}
          />
          <SecretMenu
            label={`Insert a secret into header ${i + 1}`}
            onPick={(ref) => onChange({ ...headers, [name]: value + ref })}
          />
          <button
            type="button"
            aria-label={`Remove header ${i + 1}`}
            onClick={() => {
              const next = { ...headers };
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
        onClick={() => onChange({ ...headers, "": "" })}
        disabled={"" in headers}
        className="h-7 rounded-md border border-dashed border-border text-xs text-muted-foreground hover:border-foreground hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
      >
        + Add header
      </button>
    </div>
  );
}

function BodyField({
  value,
  onChange,
}: {
  value: Record<string, unknown> | undefined;
  onChange: (body: Record<string, unknown>) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? JSON.stringify(value ?? {}, null, 2);

  let error: string | null = null;
  if (draft !== null) {
    try {
      const parsed = JSON.parse(draft);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        error = "The body must be a JSON object";
      }
    } catch (e) {
      error = `Invalid JSON: ${(e as Error).message}`;
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>Body</Label>
      <Textarea
        id={id}
        value={text}
        rows={6}
        className="font-mono"
        invalid={!!error}
        describedBy={`${id}-help`}
        onChange={(v) => {
          setDraft(v);
          try {
            const parsed = JSON.parse(v);
            if (
              parsed &&
              typeof parsed === "object" &&
              !Array.isArray(parsed)
            ) {
              onChange(parsed);
            }
          } catch {
            // Keep the draft until it parses.
          }
        }}
      />
      <p
        id={`${id}-help`}
        className={
          error
            ? "text-[11px] text-destructive"
            : "text-[11px] text-muted-foreground"
        }
      >
        {error ??
          'JSON. A value like "steps.node.field" or "{{secrets.NAME}}" is filled in when the step runs.'}
      </p>
    </div>
  );
}

export function ApiRequestFields({
  config,
  onUpdate,
}: {
  config: ApiRequestConfig;
  onUpdate: (c: Partial<ApiRequestConfig>) => void;
}) {
  const id = useId();
  const plainHttp = /^http:\/\//i.test(config.url.trim());
  const failOnErrorStatus = config.failOnErrorStatus !== false;

  return (
    <>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-method`}>Method</Label>
        <Select
          id={`${id}-method`}
          value={config.method}
          onChange={(v) =>
            onUpdate({ method: v as ApiRequestConfig["method"] })
          }
          options={METHODS.map((m) => ({ value: m, label: m }))}
        />
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-url`}>URL</Label>
        <div className="flex gap-1">
          <Input
            id={`${id}-url`}
            value={config.url}
            onChange={(v) => onUpdate({ url: v })}
            placeholder="https://api.example.com/v1/check"
            invalid={plainHttp}
            describedBy={plainHttp ? `${id}-url-warning` : undefined}
          />
          <SecretMenu
            label="Insert a secret into the URL"
            onPick={(ref) => onUpdate({ url: config.url + ref })}
          />
        </div>
        {plainHttp && (
          <p id={`${id}-url-warning`} className="text-[11px] text-destructive">
            Only HTTPS is allowed outside local development.
          </p>
        )}
      </div>

      <Field label="Headers">
        <HeaderRows
          headers={config.headers ?? {}}
          onChange={(headers) => onUpdate({ headers })}
        />
      </Field>

      {config.method !== "GET" && (
        <BodyField
          value={config.bodyTemplate}
          onChange={(bodyTemplate) => onUpdate({ bodyTemplate })}
        />
      )}

      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-timeout`}>Timeout (seconds)</Label>
        <Input
          id={`${id}-timeout`}
          type="number"
          min={1}
          max={MAX_TIMEOUT_MS / 1000}
          value={(config.timeoutMs ?? DEFAULT_TIMEOUT_MS) / 1000}
          onChange={(v) => {
            const seconds = Number(v);
            if (!Number.isFinite(seconds) || seconds <= 0) return;
            onUpdate({
              timeoutMs: Math.min(Math.round(seconds * 1000), MAX_TIMEOUT_MS),
            });
          }}
        />
      </div>

      <div className="flex items-start gap-2">
        <Checkbox
          id={`${id}-fail`}
          checked={failOnErrorStatus}
          onCheckedChange={(checked) =>
            onUpdate({ failOnErrorStatus: checked === true })
          }
          aria-describedby={`${id}-fail-help`}
        />
        <div className="flex flex-col gap-0.5">
          <label htmlFor={`${id}-fail`} className="text-xs font-medium">
            Fail on error status
          </label>
          <p
            id={`${id}-fail-help`}
            className="text-[11px] text-muted-foreground"
          >
            {failOnErrorStatus
              ? "A 4xx response fails the step. 429 and 5xx are retried first."
              : "Any final status becomes the output, after 429 and 5xx are retried."}
          </p>
        </div>
      </div>
    </>
  );
}
