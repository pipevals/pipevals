import { beforeEach, describe, expect, mock, test } from "bun:test";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster } from "sonner";
import { useOrgRoleStore } from "@/lib/stores/org-role";
import { useRunViewerStore, type RunData } from "@/lib/stores/run-viewer";
import { TriggerRunButton } from "../run-list-page-content";
import { RunSummary } from "../run-summary";
import { jsonResponse, renderWithProviders } from "@/components/__tests__/render-with-providers";

function runningRun(): RunData {
  return {
    id: "run-00000001",
    pipelineId: "pipe-1",
    pipelineSlug: "my-pipeline",
    status: "running",
    triggerPayload: null,
    triggerSchema: {},
    graphSnapshot: { nodes: [], edges: [] },
    workflowRunId: null,
    startedAt: new Date().toISOString(),
    completedAt: null,
    createdAt: new Date().toISOString(),
    stepResults: [],
  };
}

beforeEach(() => {
  useOrgRoleStore.setState({ role: "" });
  useRunViewerStore.setState({ run: null });
});

describe("run trigger menu", () => {
  test("is disabled for guests", () => {
    useOrgRoleStore.setState({ role: "guest" });
    renderWithProviders(<TriggerRunButton pipelineId="pipe-1" />);

    expect(screen.getByRole("button", { name: "Trigger Run" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "More trigger options" })).toBeDisabled();
  });

  test("is enabled for members", () => {
    useOrgRoleStore.setState({ role: "member" });
    renderWithProviders(<TriggerRunButton pipelineId="pipe-1" />);

    expect(screen.getByRole("button", { name: "Trigger Run" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "More trigger options" })).toBeEnabled();
  });
});

describe("run viewer Cancel", () => {
  test("is disabled for guests", () => {
    useOrgRoleStore.setState({ role: "guest" });
    useRunViewerStore.setState({ run: runningRun() });
    renderWithProviders(<RunSummary />);

    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  });

  test("is enabled for members", () => {
    useOrgRoleStore.setState({ role: "member" });
    useRunViewerStore.setState({ run: runningRun() });
    renderWithProviders(<RunSummary />);

    expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
  });

  test("says why the run couldn't be cancelled", async () => {
    useOrgRoleStore.setState({ role: "member" });
    useRunViewerStore.setState({ run: runningRun() });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = mock(async () =>
      jsonResponse({ error: "Run is not cancellable" }, 409),
    ) as unknown as typeof fetch;
    try {
      renderWithProviders(
        <>
          <RunSummary />
          <Toaster />
        </>,
      );
      await userEvent.setup().click(screen.getByRole("button", { name: "Cancel" }));
      expect(await screen.findByText("Run is not cancellable")).toBeInTheDocument();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
