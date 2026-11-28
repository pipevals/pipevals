"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MIN_REDACTED_LENGTH, SECRET_NAME } from "@/lib/secrets/references";

export type SecretDialogMode =
  { kind: "create" } | { kind: "replace"; name: string };

export function SecretDialog({
  mode,
  onClose,
  onSaved,
}: {
  mode: SecretDialogMode | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const id = useId();
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const replacing = mode?.kind === "replace";
  const secretName = replacing ? mode.name : name;
  const nameError =
    !replacing && name && !SECRET_NAME.test(name)
      ? "Use capital letters, digits and _, starting with a letter."
      : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretName || !value || nameError) return;
    setSaving(true);
    setError(null);
    const res = await fetch(
      replacing
        ? `/api/secrets/${encodeURIComponent(secretName)}`
        : "/api/secrets",
      {
        method: replacing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(replacing ? { value } : { name, value }),
      },
    );
    setSaving(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Failed to save the secret. Please try again.");
      return;
    }
    onSaved();
    onClose();
  };

  return (
    <Dialog open={!!mode} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>
              {replacing ? `Replace ${secretName}` : "Add secret"}
            </DialogTitle>
            <DialogDescription>
              {replacing
                ? "The new value replaces the old one for every pipeline that uses this secret."
                : "Steps that accept secrets read it as {{secrets.NAME}}. The value can't be viewed after you save it."}
            </DialogDescription>
          </DialogHeader>

          {!replacing && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-name`} className="text-sm font-medium">
                Name
              </label>
              <Input
                id={`${id}-name`}
                value={name}
                onChange={(e) => setName(e.target.value.toUpperCase())}
                placeholder="SEARCH_API_KEY"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={!!nameError || undefined}
                aria-describedby={nameError ? `${id}-name-error` : undefined}
                maxLength={64}
                autoFocus
              />
              {nameError && (
                <p id={`${id}-name-error`} className="text-xs text-destructive">
                  {nameError}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-value`} className="text-sm font-medium">
              Value
            </label>
            <Input
              id={`${id}-value`}
              type="password"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              autoComplete="new-password"
              spellCheck={false}
              autoFocus={replacing}
              aria-describedby={
                value && value.length < MIN_REDACTED_LENGTH
                  ? `${id}-value-hint`
                  : undefined
              }
            />
            {value && value.length < MIN_REDACTED_LENGTH && (
              <p
                id={`${id}-value-hint`}
                className="text-xs text-muted-foreground"
              >
                Values shorter than {MIN_REDACTED_LENGTH} characters aren&apos;t
                hidden in run output.
              </p>
            )}
          </div>

          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving || !secretName || !value || !!nameError}
            >
              {saving ? "Saving…" : replacing ? "Replace" : "Add"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
