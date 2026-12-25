import { describe, expect, test } from "bun:test";
import { screen, within } from "@testing-library/react";
import type { DatasetWithItems } from "@/lib/api/datasets";
import { renderWithProviders } from "@/components/__tests__/render-with-providers";
import { DatasetDetail } from "../dataset-detail";

/** A dataset with one item, and a column for each key of the item. */
function makeDataset(data: Record<string, unknown>): DatasetWithItems {
  const createdAt = new Date(2026, 0, 1);
  return {
    id: "ds-1",
    name: "Golden Set",
    description: null,
    schema: Object.fromEntries(Object.keys(data).map((key) => [key, ""])),
    organizationId: "org-1",
    createdBy: "user-1",
    createdAt,
    updatedAt: createdAt,
    items: [{ id: "item-1", datasetId: "ds-1", data, index: 0, createdAt }],
  };
}

describe("DatasetDetail", () => {
  test("shows an item value of any JSON type as one line of text", () => {
    const data = {
      hidden: { toString: 1 },
      nested: { user: { name: "Ada" } },
      list: ["a", 2, null],
      number: 4.5,
      text: "Canberra",
      missing: null,
    };

    renderWithProviders(<DatasetDetail dataset={makeDataset(data)} />);

    const [, itemRow] = screen.getAllByRole("row");
    const shown = within(itemRow)
      .getAllByRole("cell")
      .slice(0, Object.keys(data).length)
      .map((cell) => cell.textContent);
    expect(shown).toEqual([
      "{ toString: 1 }",
      "{ user: {…} }",
      '["a", 2, null]',
      "4.5",
      "Canberra",
      "",
    ]);
  });
});
