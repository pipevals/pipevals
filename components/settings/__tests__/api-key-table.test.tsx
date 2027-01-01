import { expect, test } from "bun:test";
import { screen } from "@testing-library/react";
import { SWRConfig } from "swr";
import { renderWithProviders } from "@/components/__tests__/render-with-providers";
import { ApiKeyTable } from "../api-key-table";

const key = {
  id: "key-1",
  name: "CI",
  start: "abcdef",
  createdAt: "2026-12-31T12:00:00Z",
  expiresAt: "2273-06-01T12:00:00Z",
  lastRequest: null,
  enabled: true,
};

test("names the year in which a key ends", () => {
  renderWithProviders(
    <SWRConfig value={{ fallback: { "api-keys": [key] }, revalidateOnMount: false }}>
      <ApiKeyTable />
    </SWRConfig>,
  );
  expect(screen.getByText("Jun 1, 2273")).toBeInTheDocument();
});
