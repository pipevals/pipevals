import { afterEach, describe, expect, mock, test } from "bun:test";
import { screen, within } from "@testing-library/react";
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
