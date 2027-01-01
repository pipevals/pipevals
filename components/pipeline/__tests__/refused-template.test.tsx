import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useOrgRoleStore } from "@/lib/stores/org-role";
import { usePipelineBuilderStore } from "@/lib/stores/pipeline-builder";
import { PipelineList } from "../pipeline-list";
import { SaveAsTemplateDialog } from "../save-as-template-dialog";
import { jsonResponse, renderWithProviders } from "@/components/__tests__/render-with-providers";

const originalFetch = globalThis.fetch;

const answerWith = (body: unknown, status: number) => {
  const fetched = mock(async (_url: string, _init?: RequestInit) => jsonResponse(body, status));
  globalThis.fetch = fetched as unknown as typeof fetch;
  return fetched;
};

beforeEach(() => {
  useOrgRoleStore.setState({ role: "member" });
  usePipelineBuilderStore.setState({ pipelineName: "My pipeline" });
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  useOrgRoleStore.setState({ role: "" });
  usePipelineBuilderStore.setState(usePipelineBuilderStore.getInitialState(), true);
});

const refusal = {
  error: "Invalid graph",
  details: [{ message: "Graph contains a cycle" }, { message: "Too many steps" }],
};

test("the dialog for a new template says why the pipeline can't be one", async () => {
  answerWith(refusal, 400);
  const onOpenChange = mock((_open: boolean) => {});
  renderWithProviders(<SaveAsTemplateDialog open onOpenChange={onOpenChange} />);

  await userEvent.click(screen.getByRole("button", { name: "Save Template" }));

  expect(await screen.findByText("Graph contains a cycle (and 1 more)")).toBeInTheDocument();
  expect(onOpenChange).not.toHaveBeenCalled();
});

test("the form for a new pipeline says why the template can't be used", async () => {
  const fetched = answerWith(refusal, 400);
  renderWithProviders(
    <PipelineList
      initialPipelines={[]}
      templates={[
        {
          id: "template-1",
          name: "Old template",
          slug: "old-template",
          description: null,
          organizationId: "org-1",
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]}
    />,
  );

  await userEvent.click(screen.getByRole("button", { name: "New Pipeline" }));
  await userEvent.click(screen.getAllByRole("button", { name: "Old template" })[0]);
  await userEvent.click(screen.getByRole("button", { name: "Create" }));

  expect(await screen.findByText("Graph contains a cycle (and 1 more)")).toBeInTheDocument();
  expect(JSON.parse(String(fetched.mock.calls[0][1]?.body))).toEqual({
    name: "Old template",
    templateId: "template-1",
  });
});
