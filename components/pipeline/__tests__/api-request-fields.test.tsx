import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { jsonResponse, renderWithProviders } from "@/components/__tests__/render-with-providers";
import { ApiRequestFields } from "../api-request-fields";
import type { ApiRequestConfig } from "@/lib/pipeline/types";

const realFetch = globalThis.fetch;

function installSecrets(status = 200) {
  globalThis.fetch = mock(async () =>
    status === 200
      ? jsonResponse({ secrets: [{ name: "SEARCH_KEY" }] })
      : jsonResponse({ error: "Insufficient permissions" }, status),
  ) as unknown as typeof fetch;
}

beforeEach(() => installSecrets());
afterEach(() => {
  globalThis.fetch = realFetch;
});

function setup(overrides: Partial<ApiRequestConfig> = {}) {
  let config: ApiRequestConfig = {
    type: "api_request",
    url: "https://api.example.com/check",
    method: "POST",
    headers: { Authorization: "" },
    bodyTemplate: { text: "steps.llm.text" },
    ...overrides,
  };
  const onUpdate = mock((partial: Partial<ApiRequestConfig>) => {
    config = { ...config, ...partial };
    view.rerender(<ApiRequestFields config={config} onUpdate={onUpdate} />);
  });
  const view = renderWithProviders(<ApiRequestFields config={config} onUpdate={onUpdate} />);
  return { onUpdate, current: () => config };
}

describe("ApiRequestFields", () => {
  test("warns about a plain HTTP URL", async () => {
    setup({ url: "http://api.example.com" });
    expect(screen.getByLabelText("URL")).toHaveAccessibleDescription(
      "Only HTTPS is allowed outside local development.",
    );
  });

  test("inserts a secret into a header value", async () => {
    const { current } = setup();
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Insert a secret into header 1",
      }),
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: "SEARCH_KEY" }));
    expect(current().headers).toEqual({
      Authorization: "{{secrets.SEARCH_KEY}}",
    });
  });

  test("appends the reference to what is already typed", async () => {
    const { current } = setup({ headers: { Authorization: "Bearer " } });
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Insert a secret into header 1",
      }),
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: "SEARCH_KEY" }));
    expect(current().headers?.Authorization).toBe("Bearer {{secrets.SEARCH_KEY}}");
  });

  test("headers that are one reference show no rows and stay until one is added", async () => {
    const headers = "trigger.headers" as unknown as ApiRequestConfig["headers"];
    const { current, onUpdate } = setup({ headers });
    expect(screen.queryByLabelText("Header 1 name")).not.toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "+ Add header" }));
    expect(current().headers).toEqual({ "": "" });
  });

  test("guests get no secret menu", async () => {
    installSecrets(403);
    setup();
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    expect(
      screen.queryByRole("button", { name: "Insert a secret into the URL" }),
    ).not.toBeInTheDocument();
  });

  test("hides the body for GET", () => {
    setup({ method: "GET" });
    expect(screen.queryByLabelText("Body")).not.toBeInTheDocument();
  });

  test("applies the body only when it is a valid JSON object", async () => {
    const { current } = setup({ bodyTemplate: {} });
    const body = screen.getByLabelText("Body");
    await userEvent.clear(body);
    await userEvent.type(body, '{{"q": 1');
    expect(body).toHaveAttribute("aria-invalid", "true");
    expect(current().bodyTemplate).toEqual({});

    await userEvent.type(body, "}");
    expect(body).not.toHaveAttribute("aria-invalid");
    expect(current().bodyTemplate).toEqual({ q: 1 });
  });

  test("sets the timeout in seconds, capped at 120", async () => {
    const { current } = setup();
    const timeout = screen.getByLabelText("Timeout (seconds)");
    expect(timeout).toHaveValue(30);
    await userEvent.clear(timeout);
    await userEvent.type(timeout, "500");
    expect(current().timeoutMs).toBe(120_000);
  });

  test("turns off failing on error statuses", async () => {
    const { current } = setup();
    const box = screen.getByRole("checkbox", { name: "Fail on error status" });
    expect(box).toBeChecked();
    await userEvent.click(box);
    expect(current().failOnErrorStatus).toBe(false);
  });
});
