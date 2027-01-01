import { describe, expect, test } from "bun:test";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/components/__tests__/render-with-providers";
import { apiRequestOutput, generateOutput, judgeOutput } from "@/lib/lab/fixtures";
import { JsonTree } from "../json-tree";

describe("JsonTree", () => {
  test("opens two levels and keeps deeper containers closed with a count", () => {
    renderWithProviders(<JsonTree value={judgeOutput} label="Output" rootPath="steps.judge" />);

    expect(screen.getByRole("list", { name: "Output" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "object" })).toHaveAttribute("aria-expanded", "true");
    const criteria = screen.getByRole("button", { name: "criteria" });
    expect(criteria).toHaveAttribute("aria-expanded", "false");
    expect(criteria.parentElement).toHaveTextContent("4 keys");
    expect(
      screen.queryByRole("button", {
        name: "Copy path steps.judge.object.criteria.accuracy",
      }),
    ).toBeNull();
  });

  test("expands and collapses a node", async () => {
    const user = userEvent.setup();
    renderWithProviders(<JsonTree value={judgeOutput} label="Output" rootPath="steps.judge" />);
    const criteria = screen.getByRole("button", { name: "criteria" });

    await user.click(criteria);
    expect(criteria).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByRole("button", {
        name: "Copy path steps.judge.object.criteria.accuracy",
      }),
    ).toBeInTheDocument();

    await user.click(criteria);
    expect(criteria).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByRole("button", {
        name: "Copy path steps.judge.object.criteria.accuracy",
      }),
    ).toBeNull();
  });

  test("copies the dot-path of a key inside an array", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <JsonTree value={apiRequestOutput} label="Output" rootPath="steps.search" />,
    );

    await user.click(screen.getByRole("button", { name: "results" }));
    await user.click(screen.getByRole("button", { name: "item 0" }));
    await user.click(
      screen.getByRole("button", {
        name: "Copy path steps.search.body.results[0].title",
      }),
    );

    expect(await navigator.clipboard.readText()).toBe("steps.search.body.results[0].title");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Copied path steps.search.body.results[0].title",
    );
  });

  test("brackets keys that a dot-path can't spell", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <JsonTree value={{ "my key": { "a.b": 1 } }} label="Trigger" rootPath="trigger" />,
    );

    await user.click(
      screen.getByRole("button", {
        name: 'Copy path trigger["my key"]["a.b"]',
      }),
    );
    expect(await navigator.clipboard.readText()).toBe('trigger["my key"]["a.b"]');
  });

  test("copies a container as JSON and a string as its text", async () => {
    const user = userEvent.setup();
    renderWithProviders(<JsonTree value={judgeOutput} label="Output" rootPath="steps.judge" />);

    await user.click(
      screen.getByRole("button", {
        name: "Copy the value of steps.judge.object.criteria",
      }),
    );
    expect(JSON.parse(await navigator.clipboard.readText())).toEqual(judgeOutput.object.criteria);

    await user.click(
      screen.getByRole("button", {
        name: "Copy the value of steps.judge.object.verdict",
      }),
    );
    expect(await navigator.clipboard.readText()).toBe("pass");
  });

  test("shortens a long string until it's expanded", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <JsonTree value={generateOutput} label="Output" rootPath="steps.generate" />,
    );
    const more = screen.getByRole("button", { name: /^text: \+\d+ chars$/ });
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/Parliament first met there/)).toBeNull();

    await user.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/Parliament first met there/)).toBeInTheDocument();
  });

  test("shows keys without path buttons when there's no root path", () => {
    renderWithProviders(<JsonTree value={{ name: "DotPathError" }} label="Error" />);

    expect(screen.getByText("name")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Copy path/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Copy the value of name" })).toBeInTheDocument();
  });

  test("shows a scalar root as one value", () => {
    renderWithProviders(<JsonTree value={null} label="Output" />);
    expect(screen.getByLabelText("Output")).toHaveTextContent("null");
  });

  describe("with many entries", () => {
    const rows = (name: string) =>
      within(screen.getByRole("list", { name })).getAllByRole("listitem").length;

    test("shows the first 200, and 1,000 more with each click", async () => {
      const user = userEvent.setup();
      renderWithProviders(<JsonTree value={Array(1_500).fill(0)} label="Output" />);
      expect(rows("Output")).toBe(200);

      await user.click(
        screen.getByRole("button", { name: "Show 1,000 more entries (200 of 1,500 shown)" }),
      );
      expect(rows("Output")).toBe(1_200);

      await user.click(
        screen.getByRole("button", { name: "Show 300 more entries (1,200 of 1,500 shown)" }),
      );
      expect(rows("Output")).toBe(1_500);
      expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
    });

    test("shows all of 200", () => {
      const value = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`key${i}`, i]));
      renderWithProviders(<JsonTree value={value} label="Output" />);
      expect(rows("Output")).toBe(200);
      expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
    });

    test("opens a long list inside an object in the same way", async () => {
      const user = userEvent.setup();
      renderWithProviders(<JsonTree value={{ found: Array(201).fill(0) }} label="Output" />);
      expect(rows("Output")).toBe(1);

      await user.click(screen.getByRole("button", { name: "found" }));
      expect(rows("Output")).toBe(201);

      await user.click(
        screen.getByRole("button", { name: "Show 1 more entry (200 of 201 shown)" }),
      );
      expect(rows("Output")).toBe(202);
    });
  });
});
