"use client";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/**
 * "Load more" control for paginated lists. Renders nothing once every item is
 * loaded and is disabled while the next page is loading.
 */
export function LoadMoreButton({
  hasMore,
  loading,
  onLoadMore,
  className,
}: {
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
  className?: string;
}) {
  if (!hasMore) return null;

  return (
    <div className={cn("flex justify-center", className)}>
      <Button
        size="sm"
        variant="outline"
        onClick={onLoadMore}
        disabled={loading}
      >
        {loading ? "Loading…" : "Load more"}
      </Button>
    </div>
  );
}
