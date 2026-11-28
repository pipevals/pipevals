import { afterEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TasksPageContent } from "../tasks-page-content";
import {
  jsonResponse,
  renderWithProviders,
  requestUrl,
} from "@/components/__tests__/render-with-providers";

const BASE_TIME = Date.parse("2026-11-01T12:00:00Z");

function makeTasks(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `task-${String(i).padStart(4, "0")}`,
    runId: `run-${String(i).padStart(4, "0")}`,
    nodeId: "review",
    status: "pending",
    reviewerIndex: 0,
    reviewedBy: null,
    createdAt: new Date(BASE_TIME - i * 60_000).toISOString(),
    completedAt: null,
    reviewerName: null,
  }));
}

const originalFetch = globalThis.fetch;

function serveTasks(tasks: unknown[]) {
  const fetchMock = mock(async (input: RequestInfo | URL) => {
    const url = requestUrl(input);
    if (url.pathname === "/api/pipelines/p1/tasks") {
      const limit = Number(url.searchParams.get("limit") ?? 200);
      const offset = Number(url.searchParams.get("offset") ?? 0);
      return jsonResponse({
        data: tasks.slice(offset, offset + limit),
        totalCount: tasks.length,
      });
    }
    return jsonResponse({ error: "Not found" }, 404);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function queueItems() {
  return screen.queryAllByText(/^Review #/);
}

describe("task queue pagination", () => {
  test("loads the next page of tasks with Load more", async () => {
    const fetchMock = serveTasks(makeTasks(250));
    const user = userEvent.setup();

    renderWithProviders(<TasksPageContent pipelineId="p1" />);

    await waitFor(() => expect(queueItems()).toHaveLength(200));
    expect(screen.getByText("200 pending")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Load more" }));

    await waitFor(() => expect(queueItems()).toHaveLength(250));
    expect(screen.getByText("250 pending")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Load more" }),
    ).not.toBeInTheDocument();

    const offsets = fetchMock.mock.calls
      .map(([input]) => requestUrl(input))
      .filter((url) => url.pathname === "/api/pipelines/p1/tasks")
      .map((url) => url.searchParams.get("offset"));
    expect(offsets).toContain("200");
  });

  test("shows no Load more when every task fits on one page", async () => {
    serveTasks(makeTasks(3));

    renderWithProviders(<TasksPageContent pipelineId="p1" />);

    await waitFor(() => expect(queueItems()).toHaveLength(3));
    expect(
      screen.queryByRole("button", { name: "Load more" }),
    ).not.toBeInTheDocument();
  });
});
