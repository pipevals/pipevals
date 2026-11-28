import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DatasetSummary } from "@/lib/api/datasets";
import { DatasetList } from "../dataset-list";
import { useOrgRoleStore } from "@/lib/stores/org-role";
import {
  jsonResponse,
  renderWithProviders,
  requestUrl,
} from "@/components/__tests__/render-with-providers";

function makeDatasets(count: number): DatasetSummary[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `ds-${i}`,
    name: `Dataset ${i}`,
    description: null,
    schema: { prompt: "" },
    organizationId: "org-1",
    createdBy: "user-1",
    createdAt: new Date(2026, 0, 1),
    updatedAt: new Date(2026, 0, 1),
    itemCount: 1,
  }));
}

const originalFetch = globalThis.fetch;

/** Serves `all` from `GET /api/datasets` with `limit` and `offset`. */
function serveDatasets(all: DatasetSummary[]) {
  const fetchMock = mock(async (input: RequestInfo | URL) => {
    const url = requestUrl(input);
    const limit = Number(url.searchParams.get("limit") ?? 200);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    return jsonResponse({
      data: all.slice(offset, offset + limit),
      totalCount: all.length,
    });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

function datasetLinks() {
  return screen
    .getAllByRole("link")
    .filter((a) => a.textContent?.startsWith("Dataset "));
}

beforeEach(() => {
  globalThis.fetch = originalFetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("DatasetList pagination", () => {
  test("loads the next page with Load more and hides it when all are loaded", async () => {
    const all = makeDatasets(250);
    const fetchMock = serveDatasets(all);
    const user = userEvent.setup();

    renderWithProviders(
      <DatasetList
        initialDatasets={all.slice(0, 200)}
        initialTotalCount={all.length}
      />,
    );

    expect(datasetLinks()).toHaveLength(200);
    expect(screen.queryByText("Dataset 249")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Load more" }));

    await waitFor(() => expect(datasetLinks()).toHaveLength(250));
    expect(screen.getByText("Dataset 249")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Load more" }),
    ).not.toBeInTheDocument();

    const offsets = fetchMock.mock.calls.map(([input]) =>
      requestUrl(input).searchParams.get("offset"),
    );
    expect(offsets).toContain("200");
  });

  test("shows no Load more when the first page holds every dataset", () => {
    const all = makeDatasets(3);
    serveDatasets(all);

    renderWithProviders(
      <DatasetList initialDatasets={all} initialTotalCount={all.length} />,
    );

    expect(datasetLinks()).toHaveLength(3);
    expect(
      screen.queryByRole("button", { name: "Load more" }),
    ).not.toBeInTheDocument();
  });
});

describe("DatasetList for guests", () => {
  afterEach(() => {
    useOrgRoleStore.setState({ role: "" });
  });

  test("disables the empty-state create button for guests", () => {
    serveDatasets([]);
    useOrgRoleStore.setState({ role: "guest" });

    renderWithProviders(
      <DatasetList initialDatasets={[]} initialTotalCount={0} />,
    );

    expect(
      screen.getByRole("button", { name: "Create your first dataset" }),
    ).toBeDisabled();
  });

  test("keeps it enabled for members", () => {
    serveDatasets([]);
    useOrgRoleStore.setState({ role: "member" });

    renderWithProviders(
      <DatasetList initialDatasets={[]} initialTotalCount={0} />,
    );

    expect(
      screen.getByRole("button", { name: "Create your first dataset" }),
    ).toBeEnabled();
  });
});
