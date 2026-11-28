import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  jsonResponse,
  renderWithProviders,
  requestUrl,
} from "@/components/__tests__/render-with-providers";
import { SecretsTable, type SecretRow } from "../secrets-table";
import { useOrgRoleStore } from "@/lib/stores/org-role";

const realFetch = globalThis.fetch;
let secrets: SecretRow[];
let calls: { method: string; url: string; body: unknown }[];

function secret(name: string): SecretRow {
  return {
    name,
    createdAt: "2026-11-01T10:00:00Z",
    updatedAt: "2026-11-02T10:00:00Z",
    lastUsedAt: null,
  };
}

function installFetch(listStatus = 200) {
  globalThis.fetch = mock(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = requestUrl(input);
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ method, url: url.pathname, body });
      if (method === "GET") {
        return listStatus === 200
          ? jsonResponse({ secrets })
          : jsonResponse({ error: "Insufficient permissions" }, listStatus);
      }
      if (method === "POST") {
        if (body.name === "TAKEN") {
          return jsonResponse(
            { error: "A secret named TAKEN already exists" },
            409,
          );
        }
        secrets = [...secrets, secret(body.name)];
        return jsonResponse(secret(body.name), 201);
      }
      if (method === "DELETE") {
        secrets = secrets.filter(
          (s) => url.pathname !== `/api/secrets/${s.name}`,
        );
        return new Response(null, { status: 204 });
      }
      return jsonResponse(secrets[0]);
    },
  ) as unknown as typeof fetch;
}

beforeEach(() => {
  secrets = [secret("SEARCH_KEY")];
  calls = [];
  useOrgRoleStore.setState({ role: "owner" });
  installFetch();
});

afterEach(() => {
  globalThis.fetch = realFetch;
  useOrgRoleStore.setState({ role: "" });
});

describe("SecretsTable", () => {
  test("lists names without values", async () => {
    renderWithProviders(<SecretsTable />);
    expect(await screen.findByText("SEARCH_KEY")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add secret" })).toBeEnabled();
  });

  test("adds a secret", async () => {
    renderWithProviders(<SecretsTable />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Add secret" }),
    );

    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Name"), "new_token");
    expect(within(dialog).getByLabelText("Name")).toHaveValue("NEW_TOKEN");
    await userEvent.type(within(dialog).getByLabelText("Value"), "tok-123");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add" }));

    expect(await screen.findByText("NEW_TOKEN")).toBeInTheDocument();
    expect(calls).toContainEqual({
      method: "POST",
      url: "/api/secrets",
      body: { name: "NEW_TOKEN", value: "tok-123" },
    });
  });

  test("shows the API's error and keeps the dialog open", async () => {
    renderWithProviders(<SecretsTable />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Add secret" }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Name"), "TAKEN");
    await userEvent.type(within(dialog).getByLabelText("Value"), "x");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "A secret named TAKEN already exists",
    );
  });

  test("refuses a name that doesn't start with a letter", async () => {
    renderWithProviders(<SecretsTable />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Add secret" }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Name"), "1KEY");
    await userEvent.type(within(dialog).getByLabelText("Value"), "x");

    expect(within(dialog).getByLabelText("Name")).toHaveAccessibleDescription(
      "Use capital letters, digits and _, starting with a letter.",
    );
    expect(within(dialog).getByRole("button", { name: "Add" })).toBeDisabled();
  });

  test("warns that a short value isn't redacted", async () => {
    renderWithProviders(<SecretsTable />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Add secret" }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Value"), "abc");
    expect(within(dialog).getByLabelText("Value")).toHaveAccessibleDescription(
      "Values shorter than 4 characters aren't hidden in run output.",
    );
  });

  test("replaces a value", async () => {
    renderWithProviders(<SecretsTable />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Actions for SEARCH_KEY" }),
    );
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Replace value" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByLabelText("Name")).not.toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText("Value"), "rotated");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Replace" }),
    );

    await waitFor(() =>
      expect(calls).toContainEqual({
        method: "PUT",
        url: "/api/secrets/SEARCH_KEY",
        body: { value: "rotated" },
      }),
    );
  });

  test("deletes after confirming", async () => {
    renderWithProviders(<SecretsTable />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Actions for SEARCH_KEY" }),
    );
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Delete" }),
    );
    const confirm = await screen.findByRole("alertdialog");
    await userEvent.click(
      within(confirm).getByRole("button", { name: "Delete" }),
    );

    expect(await screen.findByText("No secrets")).toBeInTheDocument();
  });

  test("members see the list without actions", async () => {
    useOrgRoleStore.setState({ role: "member" });
    renderWithProviders(<SecretsTable />);
    expect(await screen.findByText("SEARCH_KEY")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add secret" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Actions for SEARCH_KEY" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "Only owners and admins can add, replace or delete secrets.",
      ),
    ).toBeInTheDocument();
  });

  test("guests are told they can't see secrets", async () => {
    useOrgRoleStore.setState({ role: "guest" });
    installFetch(403);
    renderWithProviders(<SecretsTable />);
    expect(
      await screen.findByText("Guests can't see this organization's secrets."),
    ).toBeInTheDocument();
  });
});
