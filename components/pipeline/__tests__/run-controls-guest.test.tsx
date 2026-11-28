import { beforeEach, describe, expect, test } from "bun:test";
import { screen } from "@testing-library/react";
import { useOrgRoleStore } from "@/lib/stores/org-role";
import { useRunViewerStore, type RunData } from "@/lib/stores/run-viewer";
import { TriggerRunButton } from "../run-list-page-content";
import { RunSummary } from "../run-summary";
import { renderWithProviders } from "@/components/__tests__/render-with-providers";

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
    expect(
      screen.getByRole("button", { name: "More trigger options" }),
    ).toBeDisabled();
  });

  test("is enabled for members", () => {
    useOrgRoleStore.setState({ role: "member" });
    renderWithProviders(<TriggerRunButton pipelineId="pipe-1" />);

    expect(screen.getByRole("button", { name: "Trigger Run" })).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "More trigger options" }),
    ).toBeEnabled();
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
});
