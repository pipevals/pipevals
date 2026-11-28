"use client";

import { useCallback, useMemo } from "react";
import useSWRInfinite, {
  unstable_serialize,
  type SWRInfiniteConfiguration,
  type SWRInfiniteKeyLoader,
} from "swr/infinite";
import type { PaginatedResponse } from "@/lib/api/pagination";
import { PAGE_SIZE } from "@/lib/fetcher";

/** The URL of page `pageIndex` of a paginated list API. */
export function pageUrl(baseUrl: string, pageIndex: number): string {
  const separator = baseUrl.includes("?") ? "&" : "?";
  return `${baseUrl}${separator}limit=${PAGE_SIZE}&offset=${pageIndex * PAGE_SIZE}`;
}

function pageKey(baseUrl: string | null): SWRInfiniteKeyLoader {
  return (pageIndex, previousPage: PaginatedResponse<unknown> | null) => {
    if (!baseUrl) return null;
    if (previousPage && pageIndex * PAGE_SIZE >= previousPage.totalCount) {
      return null;
    }
    return pageUrl(baseUrl, pageIndex);
  };
}

/**
 * The SWR cache key of the list at `baseUrl`. Pass it to the global `mutate`
 * to re-fetch the list from outside the component that shows it.
 */
export function paginatedListKey(baseUrl: string): string {
  return unstable_serialize(pageKey(baseUrl));
}

/** Every item of the loaded pages, in page order, without duplicates. */
export function flattenPages<T extends { id: string }>(
  pages: PaginatedResponse<T>[] | undefined,
): T[] {
  if (!pages) return [];
  const seen = new Set<string>();
  const items: T[] = [];
  for (const page of pages) {
    for (const item of page.data) {
      // Offsets shift when items are added or removed between page fetches,
      // so the same item can arrive on two pages.
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
  }
  return items;
}

export interface PaginatedList<T> {
  /** The loaded pages, or undefined until the first one arrives. */
  pages: PaginatedResponse<T>[] | undefined;
  /** Every item of the loaded pages, without duplicates. */
  items: T[];
  /** Whether the API has items past the loaded pages. */
  hasMore: boolean;
  isLoading: boolean;
  /** Whether the next page is being fetched. */
  isLoadingMore: boolean;
  error: unknown;
  /** Fetch the next page and append it. */
  loadMore: () => void;
  /** Re-fetch every loaded page. */
  refresh: () => Promise<unknown>;
}

/**
 * Loads a paginated list API (`{ data, totalCount }` with `limit` and
 * `offset`) one page at a time. `loadMore` appends the next page; polling and
 * `refresh` re-fetch every loaded page.
 */
export function usePaginatedList<T extends { id: string }>(
  baseUrl: string | null,
  config?: SWRInfiniteConfiguration<PaginatedResponse<T>>,
): PaginatedList<T> {
  const {
    data: pages,
    error,
    isLoading,
    isValidating,
    size,
    setSize,
    mutate,
  } = useSWRInfinite<PaginatedResponse<T>>(pageKey(baseUrl), {
    // Re-fetch all loaded pages together, not just the first, so pages stay
    // consistent with each other when items are added or removed.
    revalidateAll: true,
    ...config,
  });

  const items = useMemo(() => flattenPages(pages), [pages]);

  const loadedPages = pages?.length ?? 0;
  const lastPage = pages?.[loadedPages - 1];
  const hasMore =
    lastPage !== undefined && loadedPages * PAGE_SIZE < lastPage.totalCount;
  const isLoadingMore = isValidating && size > loadedPages;

  const loadMore = useCallback(() => {
    // From the loaded pages rather than `size`: `size` stays ahead of them
    // when the list shrinks and the last page no longer exists.
    void setSize(loadedPages + 1);
  }, [setSize, loadedPages]);

  const refresh = useCallback(() => mutate(), [mutate]);

  return {
    pages,
    items,
    hasMore,
    isLoading,
    isLoadingMore,
    error,
    loadMore,
    refresh,
  };
}
