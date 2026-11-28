import { describe, expect, test } from "bun:test";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "@/components/__tests__/render-with-providers";
import { stubResizeObserver } from "@/components/__tests__/stub-resize-observer";
import { generateOutput, triggerPayload } from "@/lib/lab/fixtures";
import { TaskDisplayData } from "../task-display-data";

stubResizeObserver();

describe("TaskDisplayData", () => {
  test("shows a string as prose", () => {
    renderWithProviders(
      <TaskDisplayData displayData={{ Prompt: triggerPayload.prompt }} />,
    );
    expect(screen.getByText(triggerPayload.prompt)).toBeInTheDocument();
  });

  test("shows an AI step output as prose with its usage", () => {
    renderWithProviders(
      <TaskDisplayData displayData={{ Answer: generateOutput }} />,
    );
    expect(
      screen.getByRole("region", { name: "Answer: Text response" }),
    ).toHaveTextContent("The capital of Australia is Canberra.");
    expect(screen.getByRole("list", { name: "Usage" })).toHaveTextContent(
      "In412",
    );
  });

  test("shows other JSON as a tree without path copying", () => {
    renderWithProviders(
      <TaskDisplayData displayData={{ Metadata: triggerPayload.metadata }} />,
    );
    expect(screen.getByRole("button", { name: "tags" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.queryByRole("button", { name: /^Copy path/ })).toBeNull();
  });

  test("renders a prompt with a line separator inside a heading", () => {
    renderWithProviders(
      <TaskDisplayData displayData={{ Prompt: "# Title\u2028more text" }} />,
    );
    expect(screen.getByText("Title")).toBeInTheDocument();
    expect(screen.getByText("more text")).toBeInTheDocument();
  });

  test("shows long answers in full", () => {
    const text = "A long answer. ".repeat(80);
    renderWithProviders(<TaskDisplayData displayData={{ Answer: text }} />);
    expect(screen.queryByRole("button", { name: /Show all/ })).toBeNull();
  });
});
