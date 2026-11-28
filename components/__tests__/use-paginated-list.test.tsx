import { afterEach, describe, expect, mock, test } from "bun:test";
import { act, screen, waitFor } from "@testing-library/react";
import { flattenPages, pageUrl, usePaginatedList } from "../use-paginated-list";
import {
  jsonResponse,
  renderWithProviders,
  requestUrl,
} from "./render-with-providers";

describe("pageUrl", () => {
  test("adds limit and offset for the page index", () => {
    expect(pageUrl("/api/datasets", 0)).toBe(
      "/api/datasets?limit=200&offset=0",
    );
    expect(pageUrl("/api/datasets", 2)).toBe(
      "/api/datasets?limit=200&offset=400",
    );
  });

  test("appends to an existing query string", () => {
    expect(pageUrl("/api/pipelines/p1/tasks?status=pending", 1)).toBe(
      "/api/pipelines/p1/tasks?status=pending&limit=200&offset=200",
    );
  });
});

describe("flattenPages", () => {
  test("returns nothing before the first page arrives", () => {
    expect(flattenPages(undefined)).toEqual([]);
  });

  test("concatenates pages in order", () => {
    const items = flattenPages([
      { data: [{ id: "a" }, { id: "b" }], totalCount: 3 },
      { data: [{ id: "c" }], totalCount: 3 },
    ]);
    expect(items.map((i) => i.id)).toEqual(["a", "b", "c"]);
  });

  test("drops an item repeated on the next page after offsets shift", () => {
    const items = flattenPages([
      { data: [{ id: "new" }, { id: "a" }], totalCount: 4 },
      { data: [{ id: "a" }, { id: "b" }], totalCount: 4 },
    ]);
    expect(items.map((i) => i.id)).toEqual(["new", "a", "b"]);
  });
});

describe("usePaginatedList", () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  function List({ refreshInterval }: { refreshInterval: number }) {
    const { items, hasMore, loadMore } = usePaginatedList<{
      id: string;
      label: string;
    }>("/api/items", { refreshInterval });
    return (
      <>
        <p data-testid="count">{items.length}</p>
        <p data-testid="last">{items.at(-1)?.label}</p>
        {hasMore && <button onClick={loadMore}>more</button>}
      </>
    );
  }

  test("polling re-fetches every loaded page, not just the first", async () => {
    const items = Array.from({ length: 250 }, (_, i) => ({
      id: `item-${i}`,
      label: `running ${i}`,
    }));
    globalThis.fetch = mock(async (input: RequestInfo | URL) => {
      const url = requestUrl(input);
      const offset = Number(url.searchParams.get("offset"));
      const limit = Number(url.searchParams.get("limit"));
      return jsonResponse({
        data: items.slice(offset, offset + limit),
        totalCount: items.length,
      });
    }) as unknown as typeof fetch;

    renderWithProviders(<List refreshInterval={50} />);
    await waitFor(() =>
      expect(screen.getByTestId("count")).toHaveTextContent("200"),
    );

    act(() => screen.getByRole("button", { name: "more" }).click());
    await waitFor(() =>
      expect(screen.getByTestId("count")).toHaveTextContent("250"),
    );
    expect(screen.getByTestId("last")).toHaveTextContent("running 249");

    // An item on the second page changes on the server.
    items[249] = { id: "item-249", label: "completed 249" };

    await waitFor(() =>
      expect(screen.getByTestId("last")).toHaveTextContent("completed 249"),
    );
  });
});
