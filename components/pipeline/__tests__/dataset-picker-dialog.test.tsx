import { afterEach, describe, expect, mock, test } from "bun:test";
import { screen } from "@testing-library/react";
import { DatasetPickerDialog } from "../dataset-picker-dialog";
import {
  jsonResponse,
  renderWithProviders,
  requestUrl,
} from "@/components/__tests__/render-with-providers";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("DatasetPickerDialog", () => {
  test("offers a compatible dataset past the first page of datasets", async () => {
    // 250 datasets; only the oldest one matches the pipeline's schema.
    const datasets = Array.from({ length: 250 }, (_, i) => ({
      id: `ds-${i}`,
      name: `Dataset ${i}`,
      description: null,
      schema: i === 249 ? { prompt: "" } : { question: "" },
      itemCount: 5,
    }));
    globalThis.fetch = mock(async (input: RequestInfo | URL) => {
      const url = requestUrl(input);
      const limit = Number(url.searchParams.get("limit") ?? 200);
      const offset = Number(url.searchParams.get("offset") ?? 0);
      return jsonResponse({
        data: datasets.slice(offset, offset + limit),
        totalCount: datasets.length,
      });
    }) as unknown as typeof fetch;

    renderWithProviders(
      <DatasetPickerDialog
        open
        onOpenChange={() => {}}
        pipelineId="p1"
        triggerSchema={{ prompt: "" }}
      />,
    );

    expect(await screen.findByText("Dataset 249")).toBeInTheDocument();
    expect(
      screen.queryByText("No compatible datasets"),
    ).not.toBeInTheDocument();
  });
});
