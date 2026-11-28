import { describe, expect, test } from "bun:test";
import { flattenPages, pageUrl } from "../use-paginated-list";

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
