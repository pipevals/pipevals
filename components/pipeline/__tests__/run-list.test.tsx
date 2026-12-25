import { afterEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RunList } from "../run-list";
import { TriggerRunButton } from "../run-list-page-content";
import {
  jsonResponse,
  renderWithProviders,
  requestUrl,
} from "@/components/__tests__/render-with-providers";

const BASE_TIME = Date.parse("2026-11-01T12:00:00Z");

/** `count` ad-hoc runs, newest first, one minute apart from `start`. */
function makeRuns(count: number, start = BASE_TIME) {
  return Array.from({ length: count }, (_, i) => ({
    id: `run-${String(i).padStart(4, "0")}`,
    status: "completed",
    triggerPayload: { source: `adhoc ${i}` },
    startedAt: new Date(start - i * 60_000).toISOString(),
    completedAt: new Date(start - i * 60_000 + 1000).toISOString(),
    createdAt: new Date(start - i * 60_000).toISOString(),
  }));
}

/** `count` eval runs, newest first, one day apart from `start`. */
function makeEvalRuns(count: number, start: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `eval-${i}`,
    pipelineId: "p1",
    datasetId: "ds-1",
    status: "completed",
    totalItems: 10,
    completedItems: 10,
    failedItems: 0,
    createdAt: new Date(start - i * 86_400_000).toISOString(),
  }));
}

function page<T>(all: T[], url: URL) {
  const limit = Number(url.searchParams.get("limit") ?? 200);
  const offset = Number(url.searchParams.get("offset") ?? 0);
  return jsonResponse({
    data: all.slice(offset, offset + limit),
    totalCount: all.length,
  });
}

const originalFetch = globalThis.fetch;

function serve({
  runs,
  evalRuns,
  datasets = [{ id: "ds-1", name: "Golden Set" }],
}: {
  runs: unknown[];
  evalRuns: unknown[];
  datasets?: unknown[];
}) {
  const fetchMock = mock(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = requestUrl(input);
    if (url.pathname === "/api/pipelines/p1/runs" && init?.method === "POST") {
      const [run] = makeRuns(1, Date.now());
      runs.unshift({
        ...run,
        id: "run-new",
        triggerPayload: { source: "ui" },
      });
      return jsonResponse({ runId: "run-new" }, 202);
    }
    if (url.pathname === "/api/pipelines/p1/runs") return page(runs, url);
    if (url.pathname === "/api/pipelines/p1/eval-runs") {
      return page(evalRuns, url);
    }
    if (url.pathname === "/api/datasets") return page(datasets, url);
    return jsonResponse({ error: "Not found" }, 404);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function rowTypes() {
  const body = screen.getAllByRole("rowgroup")[1];
  return within(body)
    .getAllByRole("row")
    .map((row) => (within(row).queryByText("Dataset") ? "eval" : "adhoc"));
}

describe("RunList pagination", () => {
  test("loads the next page of runs with Load more", async () => {
    const fetchMock = serve({ runs: makeRuns(250), evalRuns: [] });
    const user = userEvent.setup();

    renderWithProviders(<RunList pipelineId="p1" />);

    await waitFor(() => expect(rowTypes()).toHaveLength(200));
    expect(screen.queryByText("adhoc 249")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Load more" }));

    await waitFor(() => expect(rowTypes()).toHaveLength(250));
    expect(screen.getByText("adhoc 249")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();

    const runOffsets = fetchMock.mock.calls
      .map(([input]) => requestUrl(input))
      .filter((url) => url.pathname === "/api/pipelines/p1/runs")
      .map((url) => url.searchParams.get("offset"));
    expect(runOffsets).toContain("200");
  });

  test("holds back older eval runs until the runs before them are loaded", async () => {
    // 201 ad-hoc runs, all newer than both eval runs.
    const runs = makeRuns(201);
    const evalRuns = makeEvalRuns(2, BASE_TIME - 7 * 86_400_000);
    serve({ runs, evalRuns });
    const user = userEvent.setup();

    renderWithProviders(<RunList pipelineId="p1" />);

    // The 201st ad-hoc run is not loaded yet and belongs before the eval
    // runs, so they are not shown either.
    await waitFor(() => expect(rowTypes()).toHaveLength(200));
    expect(rowTypes()).not.toContain("eval");

    await user.click(screen.getByRole("button", { name: "Load more" }));

    await waitFor(() => expect(rowTypes()).toHaveLength(203));
    expect(rowTypes().slice(-3)).toEqual(["adhoc", "eval", "eval"]);
    expect(screen.getByText("adhoc 200")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  test("shows no Load more when every run fits on one page", async () => {
    serve({
      runs: makeRuns(3),
      evalRuns: makeEvalRuns(1, BASE_TIME - 86_400_000),
    });

    renderWithProviders(<RunList pipelineId="p1" />);

    await waitFor(() => expect(rowTypes()).toHaveLength(4));
    expect(rowTypes()).toEqual(["adhoc", "adhoc", "adhoc", "eval"]);
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });
});

describe("TriggerRunButton", () => {
  test("refreshes the runs list after triggering a run", async () => {
    serve({ runs: makeRuns(2), evalRuns: [] });
    const user = userEvent.setup();

    renderWithProviders(
      <>
        <TriggerRunButton pipelineId="p1" />
        <RunList pipelineId="p1" />
      </>,
    );

    await waitFor(() => expect(rowTypes()).toHaveLength(2));

    await user.click(screen.getByRole("button", { name: "Trigger Run" }));

    await waitFor(() => expect(rowTypes()).toHaveLength(3));
    expect(screen.getByText("ui")).toBeInTheDocument();
  });
});

describe("RunList sources", () => {
  test("shows a source of any JSON type as one line of text", async () => {
    const sources: unknown[] = [
      { toString: 1 },
      { user: { name: "Ada" } },
      ["a", 2, null],
      4.5,
      "ui",
      null,
    ];
    const runs = makeRuns(sources.length).map((run, i) => ({
      ...run,
      triggerPayload: { source: sources[i] },
    }));
    serve({ runs, evalRuns: [] });

    renderWithProviders(<RunList pipelineId="p1" />);

    await waitFor(() => expect(rowTypes()).toHaveLength(sources.length));
    const body = screen.getAllByRole("rowgroup")[1];
    const shown = within(body)
      .getAllByRole("row")
      .map((row) => within(row).getAllByRole("cell")[1].textContent);
    expect(shown).toEqual([
      "{ toString: 1 }",
      "{ user: {…} }",
      '["a", 2, null]',
      "4.5",
      "ui",
      "run-0005",
    ]);
  });
});

describe("RunList dataset names", () => {
  test("names eval runs whose dataset is past the first page of datasets", async () => {
    const datasets = Array.from({ length: 250 }, (_, i) => ({
      id: `ds-${i}`,
      name: `Dataset ${i}`,
    }));
    const [evalRun] = makeEvalRuns(1, BASE_TIME);
    serve({
      runs: [],
      evalRuns: [{ ...evalRun, datasetId: "ds-249" }],
      datasets,
    });

    renderWithProviders(<RunList pipelineId="p1" />);

    expect(await screen.findByText("Dataset 249")).toBeInTheDocument();
  });
});
