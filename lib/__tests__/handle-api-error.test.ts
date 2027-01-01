import { describe, expect, test } from "bun:test";
import { apiErrorText } from "../handle-api-error";

describe("apiErrorText", () => {
  test.each<[string, unknown, string]>([
    ["the error", { error: "Template not found" }, "Template not found"],
    [
      "the reason behind it",
      { error: "Invalid graph", details: [{ message: "Graph contains a cycle" }] },
      "Graph contains a cycle",
    ],
    [
      "the first of many reasons",
      { error: "Invalid node slugs", details: [{ message: "one" }, { message: "two" }, "three"] },
      "one (and 2 more)",
    ],
    ["a reason that is a plain text", { error: "Invalid", details: ["Too long"] }, "Too long"],
    ["the error if there are no reasons", { error: "Invalid graph", details: [] }, "Invalid graph"],
    [
      "the error if the reasons can't be read",
      { error: "Invalid graph", details: [{ code: 1 }, null, 5] },
      "Invalid graph",
    ],
    ["the error if the details are an object", { error: "No", details: { message: "x" } }, "No"],
  ])("says %s", (_name, body, text) => {
    expect(apiErrorText(body)).toBe(text);
  });

  test.each([[null], [undefined], [""], ["Bad gateway"], [5], [[]], [{}], [{ error: 5 }]])(
    "says the fallback for %j",
    (body) => {
      expect(apiErrorText(body)).toBe("Something went wrong");
      expect(apiErrorText(body, "Failed to save")).toBe("Failed to save");
    },
  );
});
