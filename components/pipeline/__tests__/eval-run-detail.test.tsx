import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster } from "sonner";
import { useOrgRoleStore } from "@/lib/stores/org-role";
import { EvalRunDetail } from "../eval-run-detail";
import {
  jsonResponse,
  renderWithProviders,
  requestUrl,
} from "@/components/__tests__/render-with-providers";

const originalFetch = globalThis.fetch;

/** Serves a finished eval run, with one run per payload and no metrics. */
function serveEvalRun(payloads: (Record<string, unknown> | null)[]) {
  const evalRun = {
    id: "e1",
    pipelineId: "p1",
    datasetId: "ds-1",
    status: "completed",
    totalItems: payloads.length,
    completedItems: payloads.length,
    failedItems: 0,
    createdAt: "2026-11-01T12:00:00.000Z",
    runs: payloads.map((triggerPayload, i) => ({
      id: `run-${i}`,
      status: "completed",
      triggerPayload,
      startedAt: "2026-11-01T12:00:00.000Z",
      completedAt: "2026-11-01T12:00:01.000Z",
      createdAt: "2026-11-01T12:00:00.000Z",
    })),
  };
  const fetchMock = mock(async (input: RequestInfo | URL) => {
    const { pathname } = requestUrl(input);
    if (pathname === "/api/pipelines/p1/eval-runs/e1") return jsonResponse(evalRun);
    if (pathname === "/api/pipelines/p1/eval-runs/e1/metrics") {
      return jsonResponse({ runs: [], aggregate: {} });
    }
    return jsonResponse({ error: "Not found" }, 404);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

/**
 * Serves an eval run with 3 of its 10 items done, until its cancel endpoint
 * is asked and answers with success. Returns what was posted.
 */
function serveRunningEvalRun(answer: () => Response | Promise<Response>) {
  let status = "running";
  const posted: string[] = [];
  globalThis.fetch = mock(async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = requestUrl(input);
    if (init?.method === "POST") {
      posted.push(pathname);
      const res = await answer();
      if (res.ok) status = "failed";
      return res;
    }
    if (pathname.endsWith("/metrics")) return jsonResponse({ runs: [], aggregate: {} });
    return jsonResponse({
      id: "e1",
      pipelineId: "p1",
      datasetId: "ds-1",
      status,
      totalItems: 10,
      completedItems: 2,
      failedItems: 1,
      createdAt: "2026-11-01T12:00:00.000Z",
      runs: [],
    });
  }) as unknown as typeof fetch;
  return posted;
}

describe("EvalRunDetail", () => {
  test("shows a payload value of any JSON type as one line of text", async () => {
    const payload = {
      hidden: { toString: 1 },
      nested: { user: { name: "Ada" } },
      list: ["a", 2, null],
      number: 4.5,
      text: "Canberra",
      missing: null,
    };
    serveEvalRun([payload, null]);

    renderWithProviders(<EvalRunDetail pipelineId="p1" evalRunId="e1" />);

    const [, body] = await screen.findAllByRole("rowgroup");
    const shown = within(body)
      .getAllByRole("row")
      .map((row) =>
        within(row)
          .getAllByRole("cell")
          .slice(0, Object.keys(payload).length)
          .map((cell) => cell.textContent),
      );
    expect(shown).toEqual([
      ["{ toString: 1 }", "{ user: {…} }", '["a", 2, null]', "4.5", "Canberra", ""],
      ["", "", "", "", "", ""],
    ]);
  });
});

describe("cancelling an eval run", () => {
  const button = () => screen.findByRole("button", { name: "Cancel eval run" });

  beforeEach(() => useOrgRoleStore.setState({ role: "member" }));
  afterEach(() => useOrgRoleStore.setState({ role: "" }));

  const show = () =>
    renderWithProviders(
      <>
        <EvalRunDetail pipelineId="p1" evalRunId="e1" />
        <Toaster />
      </>,
    );

  test("asks first, and says how many items it stops", async () => {
    const posted = serveRunningEvalRun(() => jsonResponse({ status: "cancelled", runs: 7 }));
    const user = userEvent.setup();
    show();

    await user.click(await button());
    const question = await screen.findByRole("alertdialog");
    expect(question).toHaveTextContent("7 items that haven't finished");
    await user.click(within(question).getByRole("button", { name: "Keep it running" }));
    expect(posted).toEqual([]);

    await user.click(await button());
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Cancel eval run",
      }),
    );
    expect(posted).toEqual(["/api/pipelines/p1/eval-runs/e1/cancel"]);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Cancel eval run" })).not.toBeInTheDocument(),
    );
  });

  test("shows why it couldn't be cancelled", async () => {
    serveRunningEvalRun(() =>
      jsonResponse({ error: "Every run of this eval run has finished" }, 409),
    );
    const user = userEvent.setup();
    show();

    await user.click(await button());
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Cancel eval run",
      }),
    );

    expect(await screen.findByText("Every run of this eval run has finished")).toBeInTheDocument();
    expect(await button()).toBeEnabled();
  });

  test("isn't offered for one that has finished", async () => {
    serveEvalRun([null]);
    show();
    expect(await screen.findByText("1/1 items processed")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel eval run" })).not.toBeInTheDocument();
  });

  test("is disabled for guests", async () => {
    useOrgRoleStore.setState({ role: "guest" });
    serveRunningEvalRun(() => jsonResponse({ error: "Insufficient permissions" }, 403));
    show();
    expect(await button()).toBeDisabled();
  });
});
