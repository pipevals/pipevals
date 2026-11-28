"use client";

import { useMemo } from "react";
import useSWR from "swr";
import type { PaginatedResponse } from "@/lib/api/pagination";
import { MAX_PAGE_SIZE } from "@/lib/fetcher";
import type { DatasetInfo } from "@/lib/pipeline/types/shared";

/**
 * The organization's datasets for lookups such as dataset names and the
 * dataset picker. It asks for the largest page the API serves rather than the
 * default 200, so it covers the first MAX_PAGE_SIZE datasets, newest first;
 * datasets past those are missing (their names fall back to a short id).
 */
export function useDatasetLookup<T extends DatasetInfo = DatasetInfo>(
  enabled = true,
) {
  const { data } = useSWR<PaginatedResponse<T>>(
    enabled ? `/api/datasets?limit=${MAX_PAGE_SIZE}` : null,
  );
  const datasets = data?.data;
  const nameById = useMemo(
    () => new Map((datasets ?? []).map((d) => [d.id, d.name])),
    [datasets],
  );
  return { datasets, nameById };
}
