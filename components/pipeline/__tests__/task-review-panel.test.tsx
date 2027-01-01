import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TaskReviewPanel } from "../task-review-panel";
import { useOrgRoleStore } from "@/lib/stores/org-role";
import { useTaskReviewStore } from "@/lib/stores/task-review";
import {
  jsonResponse,
  renderWithProviders,
  requestUrl,
} from "@/components/__tests__/render-with-providers";

const originalFetch = globalThis.fetch;
const task = {
  id: "t1",
  runId: "run-1",
  nodeId: "review",
  status: "pending" as const,
  reviewerIndex: 0,
  reviewedBy: null,
  createdAt: "2027-01-01T12:00:00Z",
  completedAt: null,
  reviewerName: null,
};

beforeEach(() => {
  useOrgRoleStore.setState({ role: "member" });
  useTaskReviewStore.getState().init("p1");
  useTaskReviewStore.getState().setTasks([task]);
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  useOrgRoleStore.setState({ role: "" });
});

/** Opens the task. Each submission gets the next of the answers. */
function open(loaded: object, answers: (() => Promise<Response>)[] = []) {
  const onSubmitted = mock(() => {});
  const sent: unknown[] = [];
  globalThis.fetch = mock(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (requestUrl(input).pathname === "/api/tasks/t1/submit") {
      sent.push(JSON.parse(String(init?.body)));
      return answers.shift()!();
    }
    return jsonResponse({
      ...task,
      pipelineId: "p1",
      rubric: [{ name: "notes", type: "text" }],
      displayData: { Answer: "42" },
      response: null,
      ...loaded,
    });
  }) as unknown as typeof fetch;
  renderWithProviders(<TaskReviewPanel onSubmitted={onSubmitted} />);
  return { onSubmitted, sent };
}

const submit = () => userEvent.click(screen.getByRole("button", { name: "Submit Review" }));

test("a refused review says why, and can be sent again as it is", async () => {
  const unavailable = "The review couldn't be saved. Try again in a moment.";
  const { onSubmitted, sent } = open({ alreadyReviewed: false }, [
    async () => jsonResponse({ error: unavailable }, 503),
    async () =>
      jsonResponse({ error: "Validation failed", details: [{ message: '"notes" is long' }] }, 400),
    async () => Promise.reject(new TypeError("Failed to fetch")),
    async () => new Response("<h1>Bad gateway</h1>", { status: 502 }),
    async () => jsonResponse({ id: "t1", status: "completed" }),
  ]);
  await userEvent.type(await screen.findByRole("textbox"), "Good");

  for (const reason of [
    unavailable,
    '"notes" is long',
    "Submission failed. Try again.",
    "Submission failed. Try again.",
  ]) {
    await submit();
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("Good");
  }
  expect(onSubmitted).not.toHaveBeenCalled();

  await submit();
  expect(await screen.findByText("Review submitted!")).toBeInTheDocument();
  expect(onSubmitted).toHaveBeenCalledTimes(1);
  expect(sent).toEqual(Array.from({ length: 5 }, () => ({ notes: "Good" })));
});

test("the second review of a step is for another person", async () => {
  open({ alreadyReviewed: true });

  expect(await screen.findByText("Waiting for Another Reviewer")).toBeInTheDocument();
  expect(screen.getByText(/You have already reviewed this step of the run/)).toBeInTheDocument();
  expect(screen.getByText("42")).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Submit Review" })).toBeNull();
});
