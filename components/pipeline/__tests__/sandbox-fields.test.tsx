import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  jsonResponse,
  renderWithProviders,
} from "@/components/__tests__/render-with-providers";
import { SandboxFields } from "../sandbox-fields";
import { NodePalette } from "../node-palette";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SANDBOX_TEMPLATES } from "@/lib/pipeline/sandbox-limits";
import { useOrgRoleStore } from "@/lib/stores/org-role";
import type { SandboxConfig } from "@/lib/pipeline/types";

const realFetch = globalThis.fetch;
beforeEach(() => {
  globalThis.fetch = mock(async () =>
    jsonResponse({ secrets: [{ name: "SCORER_KEY" }] }),
  ) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

function setup(overrides: Partial<SandboxConfig> = {}) {
  let config: SandboxConfig = {
    type: "sandbox",
    runtime: "node",
    code: SANDBOX_TEMPLATES.node,
    timeout: 30_000,
    ...overrides,
  };
  const onUpdate = mock((partial: Partial<SandboxConfig>) => {
    config = { ...config, ...partial };
    view.rerender(<SandboxFields config={config} onUpdate={onUpdate} />);
  });
  const view = renderWithProviders(
    <SandboxFields config={config} onUpdate={onUpdate} />,
  );
  return { current: () => config };
}

describe("SandboxFields", () => {
  test("says each run starts a billable sandbox", () => {
    setup();
    expect(
      screen.getByText(
        "Each run of this step starts a billable Vercel Sandbox.",
      ),
    ).toBeInTheDocument();
  });

  test("switching an untouched node to Python shows the Python template", async () => {
    const { current } = setup();
    await userEvent.selectOptions(screen.getByLabelText("Runtime"), "python");
    expect(current().runtime).toBe("python");
    expect(screen.getByLabelText("Code")).toHaveValue(SANDBOX_TEMPLATES.python);
  });

  test("switching runtime keeps code the user wrote", async () => {
    const { current } = setup({ code: "export default () => 42" });
    await userEvent.selectOptions(screen.getByLabelText("Runtime"), "python");
    expect(current().code).toBe("export default () => 42");
  });

  test("reads allowed domains one per line", async () => {
    const { current } = setup();
    await userEvent.type(
      screen.getByLabelText("Allowed domains"),
      "api.example.com{enter}*.npmjs.org",
    );
    expect(current().allowDomains).toEqual(["api.example.com", "*.npmjs.org"]);
  });

  test("inserts a secret into an environment variable", async () => {
    const { current } = setup({ env: { API_KEY: "" } });
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Insert a secret into variable 1",
      }),
    );
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "SCORER_KEY" }),
    );
    expect(current().env).toEqual({ API_KEY: "{{secrets.SCORER_KEY}}" });
  });

  test("caps the timeout at 300 seconds", async () => {
    const { current } = setup();
    const timeout = screen.getByLabelText("Timeout (seconds)");
    await userEvent.clear(timeout);
    await userEvent.type(timeout, "900");
    expect(current().timeout).toBe(300_000);
  });
});

describe("NodePalette", () => {
  beforeEach(() => useOrgRoleStore.setState({ role: "owner" }));

  function sandboxEntry() {
    return screen.getByText("Sandbox").closest("[draggable]") as HTMLElement;
  }

  test("shows Sandbox as unavailable when the deployment hasn't enabled it", () => {
    render(
      <TooltipProvider>
        <NodePalette />
      </TooltipProvider>,
    );
    expect(
      screen.getByText("Not enabled on this deployment"),
    ).toBeInTheDocument();
    expect(sandboxEntry()).toHaveAttribute("draggable", "false");
    expect(screen.queryByText("Coming soon")).not.toBeInTheDocument();
  });

  test("offers Sandbox when it is enabled", () => {
    render(
      <TooltipProvider>
        <NodePalette sandboxEnabled />
      </TooltipProvider>,
    );
    expect(screen.getByText("Execute code in a sandbox")).toBeInTheDocument();
    expect(sandboxEntry()).toHaveAttribute("draggable", "true");
  });
});
