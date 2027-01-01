"use client";

import { useState, useCallback, useMemo } from "react";
import useSWR from "swr";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/format";
import { apiErrorText } from "@/lib/handle-api-error";
import type { RubricField } from "@/lib/pipeline/types";
import { useTaskReviewStore } from "@/lib/stores/task-review";
import { useOrgRoleStore, selectReadOnly } from "@/lib/stores/org-role";
import { TaskDisplayData } from "./task-display-data";
import { TaskScoringForm, TaskScoringReadonly } from "./task-scoring-form";

interface TaskDetail {
  id: string;
  pipelineId: string;
  runId: string;
  nodeId: string;
  status: "pending" | "completed" | "cancelled";
  rubric: RubricField[];
  displayData: Record<string, unknown>;
  response: Record<string, unknown> | null;
  reviewerIndex: number;
  reviewedBy: string | null;
  createdAt: string;
  completedAt: string | null;
  reviewerName: string | null;
  /** Whether you have done another review of the same step of the run. */
  alreadyReviewed: boolean;
}

const FAILED = "Submission failed. Try again.";

function isComplete(rubric: RubricField[], values: Record<string, unknown>): boolean {
  return rubric.every((field) => {
    const v = values[field.name];
    if (v === undefined || v === null) return false;
    if (field.type === "text" && typeof v === "string") return v.length > 0;
    if (field.type === "select" && v === "") return false;
    return true;
  });
}

export function TaskReviewPanel({ onSubmitted }: { onSubmitted: () => void }) {
  const readOnly = useOrgRoleStore(selectReadOnly);
  const taskId = useTaskReviewStore((s) => s.selectedTaskId)!;
  const allTasks = useTaskReviewStore((s) => s.tasks);

  const { data: task, mutate } = useSWR<TaskDetail>(`/api/tasks/${taskId}`);

  const [values, setValues] = useState<Record<string, unknown>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleChange = useCallback((name: string, value: unknown) => {
    setValues((prev) => ({ ...prev, [name]: value }));
    setSubmitted(false);
    setError(null);
  }, []);

  const rubric = task?.rubric ?? [];
  const canSubmit = isComplete(rubric, values) && !submitting && !readOnly;
  const isAlreadyCompleted = task?.status === "completed";
  const isCancelled = task?.status === "cancelled";

  // Sibling tasks: same run + node, different reviewer index, completed
  const siblingReviews = useMemo(() => {
    if (!task) return [];
    return allTasks.filter(
      (t) =>
        t.runId === task.runId &&
        t.nodeId === task.nodeId &&
        t.id !== task.id &&
        t.status === "completed",
    );
  }, [task, allTasks]);

  async function handleSubmit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setSubmitted(false);
    setError(null);

    try {
      const res = await fetch(`/api/tasks/${taskId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });

      if (!res.ok) {
        setError(apiErrorText(await res.json().catch(() => null), FAILED));
        return;
      }

      setSubmitted(true);
      setValues({});
      mutate();
      onSubmitted();
    } catch {
      setError(FAILED);
    } finally {
      setSubmitting(false);
    }
  }

  if (!task) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        Loading task...
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      {/* Display Data */}
      <TaskDisplayData displayData={task.displayData} />

      {/* Scoring Panel */}
      <div className="border-t border-border bg-background p-6">
        <h3 className="mb-4 text-sm font-semibold text-foreground">
          {isCancelled
            ? "Review cancelled"
            : isAlreadyCompleted
              ? "Your Review (submitted)"
              : task.alreadyReviewed
                ? "Waiting for Another Reviewer"
                : "Your Review"}
        </h3>

        {isCancelled ? (
          <p className="text-sm text-muted-foreground">
            This review was cancelled because its run was cancelled. There is nothing left to score.
          </p>
        ) : isAlreadyCompleted ? (
          <TaskScoringReadonly
            rubric={rubric}
            values={(task.response ?? {}) as Record<string, unknown>}
          />
        ) : task.alreadyReviewed ? (
          <p className="text-sm text-muted-foreground">
            You have already reviewed this step of the run. Another person has to do this review.
          </p>
        ) : (
          <>
            <TaskScoringForm rubric={rubric} values={values} onChange={handleChange} />

            <div className="mt-4 flex items-center gap-3">
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!canSubmit}
                className={cn(
                  "rounded px-4 py-2 text-xs font-semibold transition-colors",
                  canSubmit
                    ? "bg-foreground text-background hover:opacity-90"
                    : "cursor-not-allowed bg-muted text-muted-foreground",
                )}
              >
                {submitting ? "Submitting..." : "Submit Review"}
              </button>

              {submitted && (
                <span className="text-xs font-medium text-emerald-600">Review submitted!</span>
              )}
              {error && <span className="text-xs font-medium text-destructive">{error}</span>}
            </div>
          </>
        )}
      </div>

      {/* Previously submitted sibling reviews */}
      {siblingReviews.length > 0 && (
        <div className="border-t border-border p-6">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Other Reviews
          </h3>
          <div className="flex flex-col gap-2">
            {siblingReviews.map((sibling) => (
              <div key={sibling.id} className="rounded border border-border bg-muted/30 px-4 py-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-foreground">
                    {sibling.reviewerName ?? "Reviewer"}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    {formatDateTime(sibling.completedAt)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
