"use client";

import { useState } from "react";
import useSWR from "swr";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Delete02Icon,
  MoreHorizontalIcon,
  PencilEdit02Icon,
  SquareLockPasswordIcon,
} from "@hugeicons/core-free-icons";
import { fetcher } from "@/lib/fetcher";
import { formatDateTime } from "@/lib/format";
import { useOrgRoleStore } from "@/lib/stores/org-role";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { SecretDialog, type SecretDialogMode } from "./secret-dialog";

export interface SecretRow {
  name: string;
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
}

const MANAGER_ROLES = new Set(["owner", "admin"]);

export function SecretsTable() {
  const canManage = useOrgRoleStore((s) => MANAGER_ROLES.has(s.role));
  const { data, error, isLoading, mutate } = useSWR<{ secrets: SecretRow[] }>(
    "/api/secrets",
    fetcher,
  );
  const secrets = data?.secrets ?? [];

  const [dialog, setDialog] = useState<SecretDialogMode | null>(null);
  const [dialogKey, setDialogKey] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const openDialog = (mode: SecretDialogMode) => {
    setDialogKey((k) => k + 1);
    setDialog(mode);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleteError(null);
    const res = await fetch(
      `/api/secrets/${encodeURIComponent(deleteTarget)}`,
      {
        method: "DELETE",
      },
    );
    if (!res.ok) {
      setDeleteError("Failed to delete the secret. Please try again.");
      return;
    }
    setDeleteTarget(null);
    void mutate();
  };

  const dialogElement = (
    <SecretDialog
      key={dialogKey}
      mode={dialog}
      onClose={() => setDialog(null)}
      onSaved={() => void mutate()}
    />
  );

  if (isLoading) {
    return (
      <div className="flex flex-col gap-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={i}
            className="h-12 animate-pulse rounded-lg border border-border bg-muted/40"
          />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <p className="text-sm text-muted-foreground">
        {error.message === "Insufficient permissions"
          ? "Guests can't see this organization's secrets."
          : error.message}
      </p>
    );
  }

  if (secrets.length === 0) {
    return (
      <>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={SquareLockPasswordIcon} size={24} />
            </EmptyMedia>
            <EmptyTitle>No secrets</EmptyTitle>
            <EmptyDescription>
              {canManage
                ? "Add a secret, such as an API token, for pipeline steps to use without showing it in the pipeline."
                : "Owners and admins can add secrets for pipeline steps to use."}
            </EmptyDescription>
          </EmptyHeader>
          {canManage && (
            <EmptyContent>
              <Button size="sm" onClick={() => openDialog({ kind: "create" })}>
                Add secret
              </Button>
            </EmptyContent>
          )}
        </Empty>
        {dialogElement}
      </>
    );
  }

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-4">
        <p className="text-xs text-muted-foreground">
          {canManage
            ? "Values are write-only: you can replace a value, but never see it again."
            : "Only owners and admins can add, replace or delete secrets."}
        </p>
        {canManage && (
          <Button size="sm" onClick={() => openDialog({ kind: "create" })}>
            Add secret
          </Button>
        )}
      </div>

      <div className="rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Created</TableHead>
              <TableHead>Updated</TableHead>
              <TableHead>Last used</TableHead>
              {canManage && <TableHead className="w-10" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {secrets.map((s) => (
              <TableRow key={s.name}>
                <TableCell>
                  <code className="text-xs font-medium">{s.name}</code>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {formatDateTime(s.createdAt)}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {formatDateTime(s.updatedAt)}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {formatDateTime(s.lastUsedAt)}
                </TableCell>
                {canManage && (
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label={`Actions for ${s.name}`}
                          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                          <HugeiconsIcon icon={MoreHorizontalIcon} size={16} />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onClick={() =>
                            openDialog({ kind: "replace", name: s.name })
                          }
                        >
                          <HugeiconsIcon icon={PencilEdit02Icon} size={16} />
                          Replace value
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => setDeleteTarget(s.name)}
                        >
                          <HugeiconsIcon icon={Delete02Icon} size={16} />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {dialogElement}

      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete secret</AlertDialogTitle>
            <AlertDialogDescription>
              Steps that use{" "}
              <code className="font-medium text-foreground">
                {deleteTarget}
              </code>{" "}
              will fail until a secret with that name is added again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && (
            <p className="text-xs text-destructive">{deleteError}</p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                void handleDelete();
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
