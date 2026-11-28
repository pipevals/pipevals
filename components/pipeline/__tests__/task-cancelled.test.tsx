import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TaskQueueSidebar } from "../task-queue-sidebar";
import { TaskReviewPanel } from "../task-review-panel";
import {
  useTaskReviewStore,
  type TaskListItem,
} from "@/lib/stores/task-review";
import {
  jsonResponse,
  renderWithProviders,
  requestUrl,
} from "@/components/__tests__/render-with-providers";

function task(overrides: Partial<TaskListItem>): TaskListItem {
  return {
    id: "t1",
    runId: "run-1",
    nodeId: "review",
    status: "pending",
    reviewerIndex: 0,
    reviewedBy: null,
    createdAt: "2026-11-01T12:00:00Z",
    completedAt: null,
    reviewerName: null,
    ...overrides,
  };
}

const originalFetch = globalThis.fetch;

beforeEach(() => {
  useTaskReviewStore.getState().init("p1");
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("cancelled review tasks", () => {
  test("the queue labels cancelled tasks and can filter them", async () => {
    useTaskReviewStore
      .getState()
      .setTasks([
        task({ id: "t1", runId: "run-aaaa" }),
        task({ id: "t2", runId: "run-bbbb", status: "cancelled" }),
      ]);

    renderWithProviders(
      <TaskQueueSidebar
        hasMore={false}
        loadingMore={false}
        onLoadMore={() => {}}
      />,
    );

    expect(screen.getByText("Cancelled")).toBeInTheDocument();
    expect(screen.getByText("0/1 reviewed")).toBeInTheDocument();
    expect(screen.getByText("1 pending")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "cancelled" }));

    const list = screen.getByRole("list");
    expect(within(list).getAllByRole("button")).toHaveLength(1);
    expect(within(list).getByText("Cancelled")).toBeInTheDocument();
  });

  test("a cancelled task shows a notice instead of the scoring form", async () => {
    useTaskReviewStore.getState().setTasks([task({ status: "cancelled" })]);
    useTaskReviewStore.getState().selectTask("t1");
    globalThis.fetch = mock(async (input: RequestInfo | URL) => {
      if (requestUrl(input).pathname === "/api/tasks/t1") {
        return jsonResponse({
          ...task({ status: "cancelled" }),
          pipelineId: "p1",
          rubric: [{ name: "accuracy", type: "rating", min: 1, max: 5 }],
          displayData: { Answer: "42" },
          response: null,
        });
      }
      return jsonResponse({ error: "Not found" }, 404);
    }) as unknown as typeof fetch;

    renderWithProviders(<TaskReviewPanel onSubmitted={() => {}} />);

    await waitFor(() =>
      expect(screen.getByText("Review cancelled")).toBeInTheDocument(),
    );
    expect(
      screen.getByText(/cancelled because its run was cancelled/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /submit/i })).toBeNull();
  });
});
