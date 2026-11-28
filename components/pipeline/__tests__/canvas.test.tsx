import { describe, test, expect, beforeEach, afterEach, mock } from "bun:test";
import { render, fireEvent, cleanup } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { PipelineCanvas } from "../canvas";
import { usePipelineBuilderStore } from "@/lib/stores/pipeline-builder";

// ReactFlow measures its container with ResizeObserver; JSDOM doesn't provide it.
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

let undo: ReturnType<typeof mock>;
let redo: ReturnType<typeof mock>;

beforeEach(() => {
  undo = mock(() => {});
  redo = mock(() => {});
  usePipelineBuilderStore.setState({ undo, redo });
});

afterEach(() => {
  // Unmount first so resetting the store doesn't re-render the canvas
  cleanup();
  usePipelineBuilderStore.setState(
    usePipelineBuilderStore.getInitialState(),
    true,
  );
});

function renderCanvas() {
  return render(
    <ReactFlowProvider>
      <PipelineCanvas />
    </ReactFlowProvider>,
  );
}

describe("PipelineCanvas undo/redo shortcuts", () => {
  // Browsers differ in whether Shift (or Caps Lock) upper-cases `key`
  const cases = [
    { key: "z", shiftKey: false, expected: "undo" },
    { key: "Z", shiftKey: false, expected: "undo" },
    { key: "z", shiftKey: true, expected: "redo" },
    { key: "Z", shiftKey: true, expected: "redo" },
  ] as const;

  for (const modifier of ["metaKey", "ctrlKey"] as const) {
    for (const { key, shiftKey, expected } of cases) {
      test(`${modifier} + key "${key}"${shiftKey ? " + Shift" : ""} triggers ${expected}`, () => {
        renderCanvas();

        fireEvent.keyDown(document.body, { key, shiftKey, [modifier]: true });

        expect(undo).toHaveBeenCalledTimes(expected === "undo" ? 1 : 0);
        expect(redo).toHaveBeenCalledTimes(expected === "redo" ? 1 : 0);
      });
    }
  }

  test("ignores Z without Mod", () => {
    renderCanvas();

    fireEvent.keyDown(document.body, { key: "Z", shiftKey: true });
    fireEvent.keyDown(document.body, { key: "z" });

    expect(undo).not.toHaveBeenCalled();
    expect(redo).not.toHaveBeenCalled();
  });

  for (const tag of ["input", "textarea", "select"] as const) {
    test(`ignores the shortcuts while typing in a ${tag}`, () => {
      renderCanvas();
      const field = document.createElement(tag);
      document.body.appendChild(field);

      try {
        for (const key of ["z", "Z"]) {
          fireEvent.keyDown(field, { key, metaKey: true });
          fireEvent.keyDown(field, { key, metaKey: true, shiftKey: true });
        }

        expect(undo).not.toHaveBeenCalled();
        expect(redo).not.toHaveBeenCalled();
      } finally {
        field.remove();
      }
    });
  }
});
