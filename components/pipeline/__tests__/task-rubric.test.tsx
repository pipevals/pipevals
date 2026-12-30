import { afterEach, beforeEach, describe, expect, spyOn, test, type Mock } from "bun:test";
import { cleanup } from "@testing-library/react";
import { SWRConfig } from "swr";
import { TaskReviewPanel } from "../task-review-panel";
import { TaskScoringForm } from "../task-scoring-form";
import { renderWithProviders } from "@/components/__tests__/render-with-providers";
import { isRubric } from "@/lib/pipeline/read-config";
import type { RubricField } from "@/lib/pipeline/types";
import { useTaskReviewStore } from "@/lib/stores/task-review";

/** What stored JSON can hold in any place. */
const VALUES = {
  missing: undefined,
  null: null,
  "a number": 5,
  "a boolean": true,
  "a text": "text",
  "an object": { a: 5 },
  "a list": ["a", ["b"]],
  "a list of wrong things": [null, { a: 5 }],
  "an object that can't be printed": { toString: 5 },
  "a list of one that can't be printed": [{ toString: 5 }],
};

/** A field with the parts of every type, because extra ones do no harm. */
const FIELD = { name: "r", label: "R", min: 1, max: 5, placeholder: "P", options: ["a", "b"] };
const PARTS = Object.keys(FIELD) as (keyof typeof FIELD)[];
/** For each type an answer that the API takes. The page knows no "stars". */
const ANSWERS = { rating: 3, boolean: true, text: "fine", select: "a", stars: 5 };

/** Rubrics that are fine but for one place. */
const places: [place: string, rubric: (value: unknown) => unknown][] = [
  ["a field", (value) => [{ ...FIELD, type: "text" }, value]],
  ...Object.keys(ANSWERS).flatMap((type): typeof places => [
    ...PARTS.map((part): (typeof places)[0] => [
      `the ${part} of a ${type} field`,
      (value) => [{ ...FIELD, type, [part]: value }],
    ]),
    [
      `the name of a ${type} field without a label`,
      (value) => [{ ...FIELD, type, label: undefined, name: value }],
    ],
    [
      `the name of a ${type} field whose label is an object`,
      (value) => [{ ...FIELD, type, label: {}, name: value }],
    ],
  ]),
];

/** Whether the review page shows a task with this rubric, before and after it is answered. */
function opens(rubric: unknown): boolean {
  if (!shows(rubric, "pending", {})) return false;
  const [field] = rubric as { name: string; type: unknown }[];
  const answer = ANSWERS[field?.type as keyof typeof ANSWERS];
  return shows(rubric, "completed", { [field?.name]: answer });
}

function shows(rubric: unknown, status: "pending" | "completed", response: object): boolean {
  const reviewer = { reviewerIndex: 0, reviewedBy: null, reviewerName: null };
  const dates = { createdAt: "2026-11-01T12:00:00Z", completedAt: null };
  const task = { id: "t1", runId: "r1", nodeId: "n1", status, ...reviewer, ...dates };
  useTaskReviewStore.getState().setTasks([task]);
  useTaskReviewStore.getState().selectTask("t1");
  const loaded = { ...task, pipelineId: "p1", displayData: {}, rubric, response };
  try {
    const { container } = renderWithProviders(
      <SWRConfig value={{ fallback: { "/api/tasks/t1": loaded }, revalidateOnMount: false }}>
        <TaskReviewPanel onSubmitted={() => {}} />
      </SWRConfig>,
    );
    return container.querySelector("h3")!.textContent!.startsWith("Your Review");
  } catch {
    return false;
  } finally {
    cleanup();
  }
}

let errors: Mock<typeof console.error>;

beforeEach(() => {
  useTaskReviewStore.getState().init("p1");
  // React reports each page that breaks.
  errors = spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => errors.mockRestore());

// The limit for a rating counts its scores as the page does.
test.each([
  [1, 5, 5],
  [3, 3, 1],
  [5, 1, 0],
  [1, 2.9, 2],
  ["1", "5", 5],
  [null, 5, 6],
  [undefined, 5, 0],
  [1, 300, 300],
])("a rating from %j to %j has a button for each of its %i scores", (min, max, count) => {
  const field = { name: "r", type: "rating" as const, min, max } as RubricField;
  const form = <TaskScoringForm rubric={[field]} values={{}} onChange={() => {}} />;
  const { container } = renderWithProviders(form);
  expect(container.querySelectorAll("button")).toHaveLength(count);
});

// The review step refuses what isn't a rubric, so it has to agree with the page.
describe("isRubric tells whether the review page opens, whatever it finds as", () => {
  function compare(values: Record<string, unknown>, rubricWith: (value: unknown) => unknown) {
    const page: Record<string, boolean> = {};
    const check: Record<string, boolean> = {};
    for (const [name, value] of Object.entries(values)) {
      const rubric = JSON.parse(JSON.stringify(rubricWith(value)));
      page[name] = opens(rubric);
      check[name] = isRubric(rubric);
    }
    expect(check).toEqual(page);
  }

  test.each(places)("%s", (_place, rubricWith) => compare(VALUES, rubricWith));

  test("the rubric", () => {
    // A task can't be stored without one.
    const { missing: _, null: __, ...values } = VALUES;
    compare({ ...values, "an empty list": [] }, (value) => value);
  });

  test("the type of a field", () => {
    const withType = (type: unknown) => [{ ...FIELD, type }];
    const {
      "an object that can't be printed": object,
      "a list of one that can't be printed": list,
      ...values
    } = VALUES;
    compare(values, withType);
    // The page leaves out a field whose type it doesn't know. Only the settings
    // panel, which prints the type, breaks on these two.
    for (const type of [object, list]) expect(isRubric(withType(type))).toBe(false);
  });
});
