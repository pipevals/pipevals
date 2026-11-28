"use client";

import { useEffect } from "react";
import {
  useTaskReviewStore,
  type TaskListItem,
} from "@/lib/stores/task-review";
import {
  flattenPages,
  usePaginatedList,
} from "@/components/use-paginated-list";

const POLL_INTERVAL_MS = 5000;

export function useTaskLoader(pipelineId: string) {
  const init = useTaskReviewStore((s) => s.init);
  const setTasks = useTaskReviewStore((s) => s.setTasks);

  useEffect(() => {
    init(pipelineId);
  }, [pipelineId, init]);

  const { isLoading, error, refresh, hasMore, isLoadingMore, loadMore } =
    usePaginatedList<TaskListItem>(`/api/pipelines/${pipelineId}/tasks`, {
      refreshInterval: POLL_INTERVAL_MS,
      onSuccess: (pages) => setTasks(flattenPages(pages)),
    });

  return {
    loading: isLoading,
    error: error ? String(error) : null,
    refresh,
    hasMore,
    loadingMore: isLoadingMore,
    loadMore,
  };
}
