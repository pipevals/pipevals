import "./ui-sdk-dom";
import { describe, expect, test } from "bun:test";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { renderWithProviders } from "@/components/__tests__/render-with-providers";
import {
  apiRequestOutput,
  generateOutput,
  judgeOutput,
} from "@/lib/lab/fixtures";
import { UiSdkJsonTree } from "../ui-sdk-tree";

const agent = createAgent();

function item(name: RegExp) {
  return screen.getByRole("treeitem", { name });
}

describe("UiSdkJsonTree", () => {
  test("is one tab stop, and Enter copies the focused row's path", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <UiSdkJsonTree
        value={judgeOutput}
        label="Output"
        rootPath="steps.judge"
      />,
    );
    const tree = screen.getByRole("tree", { name: "Output" });
    const tabbable = within(tree)
      .getAllByRole("treeitem")
      .filter((el) => el.tabIndex === 0);
    expect(tabbable).toHaveLength(1);

    await user.tab();
    expect(item(/^object/)).toHaveFocus();
    await user.keyboard("{ArrowDown}{Enter}");

    expect(item(/^score/)).toHaveFocus();
    expect(await navigator.clipboard.readText()).toBe(
      "steps.judge.object.score",
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Copied path steps.judge.object.score",
    );
  });

  test("Right expands a closed branch and Left closes it", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <UiSdkJsonTree
        value={judgeOutput}
        label="Output"
        rootPath="steps.judge"
      />,
    );
    const criteria = item(/^criteria/);
    expect(criteria).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("treeitem", { name: /^accuracy/ })).toBeNull();

    criteria.focus();
    await user.keyboard("{ArrowRight}");
    expect(criteria).toHaveAttribute("aria-expanded", "true");
    expect(item(/^accuracy 5/)).toBeInTheDocument();

    await user.keyboard("{ArrowLeft}");
    expect(criteria).toHaveAttribute("aria-expanded", "false");
  });

  test("a click copies a path with array indices and shows it in the path bar", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <UiSdkJsonTree
        value={apiRequestOutput}
        label="Output"
        rootPath="steps.search"
      />,
    );

    item(/^results/).focus();
    await user.keyboard("{ArrowRight}{ArrowDown}{ArrowRight}");
    await user.click(within(item(/^0 /)).getByText("title"));

    expect(await navigator.clipboard.readText()).toBe(
      "steps.search.body.results[0].title",
    );
    expect(
      screen.getByRole("button", {
        name: "Copy path steps.search.body.results[0].title",
      }),
    ).toBeInTheDocument();
  });

  test("Ctrl+C copies the focused row's value", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <UiSdkJsonTree
        value={judgeOutput}
        label="Output"
        rootPath="steps.judge"
      />,
    );

    item(/^criteria/).focus();
    await user.keyboard("{Control>}c{/Control}");

    expect(JSON.parse(await navigator.clipboard.readText())).toEqual(
      judgeOutput.object.criteria,
    );
  });

  test("a long string opens to a row with all of it", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <UiSdkJsonTree
        value={generateOutput}
        label="Output"
        rootPath="steps.generate"
      />,
    );
    const text = item(/^text/);
    expect(text).toHaveAttribute("aria-expanded", "false");

    text.focus();
    await user.keyboard("{ArrowRight}");
    expect(
      screen.getByRole("treeitem", { name: /Parliament first met there/ }),
    ).toBeInTheDocument();
  });

  test("copies values instead of paths when there's no root path", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <UiSdkJsonTree value={{ name: "DotPathError" }} label="Error" />,
    );

    await user.click(screen.getByText("name"));
    expect(await navigator.clipboard.readText()).toBe("DotPathError");
    expect(screen.queryByRole("button", { name: /^Copy path/ })).toBeNull();
  });

  test("an agent can find the tree by name and open a branch", async () => {
    renderWithProviders(
      <UiSdkJsonTree
        value={judgeOutput}
        label="Output"
        rootPath="steps.judge"
      />,
    );

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of components) {
      expect(
        entry.label,
        `${entry.component} ${entry.ref} has no name`,
      ).toBeTruthy();
    }
    expect(components.map((entry) => entry.label)).toContain("Output");

    const result = await agent.act({
      steps: [
        {
          ref: "Output",
          action: "expand",
          args: ["steps.judge.object.criteria"],
        },
      ],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(item(/^criteria/)).toHaveAttribute("aria-expanded", "true");
  });
});
