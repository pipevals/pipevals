import { beforeEach, describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConfigPanel } from "../config-panel";
import { usePipelineBuilderStore } from "@/lib/stores/pipeline-builder";

function seed(expression = "steps.judge.object.score >= 4") {
  usePipelineBuilderStore.setState(
    usePipelineBuilderStore.getInitialState(),
    true,
  );
  usePipelineBuilderStore.setState({
    selectedNodeId: "cond",
    nodes: [
      {
        id: "cond",
        type: "condition",
        position: { x: 0, y: 0 },
        data: {
          label: "Gate",
          slug: "gate",
          config: {
            type: "condition",
            expression,
            handles: ["true", "false", "legacy"],
          },
        },
      },
    ],
    edges: [
      { id: "e1", source: "cond", target: "a", sourceHandle: "true" },
      { id: "e2", source: "cond", target: "b", sourceHandle: "false" },
    ],
  });
}

const state = () => usePipelineBuilderStore.getState();
const handles = () => state().nodes[0].data.config.handles as string[];

describe("condition config panel", () => {
  beforeEach(() => seed());

  test("shows the expression and exactly two branch labels", () => {
    render(<ConfigPanel />);
    expect(screen.getByLabelText("Expression")).toHaveValue(
      "steps.judge.object.score >= 4",
    );
    expect(screen.getByLabelText("When true")).toHaveValue("true");
    expect(screen.getByLabelText("When false")).toHaveValue("false");
    expect(screen.queryByDisplayValue("legacy")).not.toBeInTheDocument();
    expect(screen.queryByText(/add handle/i)).not.toBeInTheDocument();
  });

  test("shows a parse error as you type", async () => {
    render(<ConfigPanel />);
    const field = screen.getByLabelText("Expression");
    await userEvent.clear(field);
    await userEvent.type(field, "steps.judge.object.score >");

    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription(
      'Expected a value after ">" at the end',
    );
    expect(state().nodes[0].data.config.expression).toBe(
      "steps.judge.object.score >",
    );

    await userEvent.type(field, " 3");
    expect(field).not.toHaveAttribute("aria-invalid");
  });

  test("renaming a branch moves its edges", async () => {
    render(<ConfigPanel />);
    const field = screen.getByLabelText("When true");
    await userEvent.clear(field);
    await userEvent.type(field, "pass");

    expect(handles()).toEqual(["pass", "false", "legacy"]);
    expect(state().edges.map((e) => e.sourceHandle)).toEqual(["pass", "false"]);
  });

  test("an empty or duplicate label is not applied", async () => {
    render(<ConfigPanel />);
    const field = screen.getByLabelText("When true");
    await userEvent.clear(field);
    expect(field).toHaveAccessibleDescription("Enter a label");

    await userEvent.type(field, "false");
    expect(field).toHaveAccessibleDescription(
      "The two labels must be different",
    );
    expect(handles()[0]).not.toBe("false");
    expect(state().edges[0].sourceHandle).not.toBe("false");

    await userEvent.type(field, "y");
    expect(field).not.toHaveAttribute("aria-invalid");
    expect(handles()[0]).toBe("falsey");
    expect(state().edges[0].sourceHandle).toBe("falsey");
  });
});
