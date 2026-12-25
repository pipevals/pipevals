import type { Metadata } from "next";
import { cache } from "react";
import { redirect } from "next/navigation";
import { requirePipeline } from "@/lib/api/auth";
import { AppHeader } from "@/components/app-header";
import { PipelineSubNav } from "@/components/pipeline/pipeline-sub-nav";
import { PipelineToolbar } from "@/components/pipeline/toolbar";
import { PipelineEditor } from "@/components/pipeline/pipeline-editor";
import { RoleInit } from "@/components/role-init";
import { sandboxStepsEnabled } from "@/lib/pipeline/sandbox-limits";

type Props = { params: Promise<{ id: string }> };

/** One lookup for the page and its title, so the name goes only to the pipeline's organization. */
const loadPipeline = cache((id: string) => requirePipeline(id, { withRole: true }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const result = await loadPipeline(id);
  return { title: "error" in result ? "Pipeline" : result.pipeline.name };
}

export default async function PipelineEditorPage({ params }: Props) {
  const { id } = await params;

  const result = await loadPipeline(id);
  if ("error" in result) redirect("/pipelines");

  const { pipeline, session, role } = result;
  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <RoleInit role={role} />
      <AppHeader user={session.user} />
      <PipelineSubNav pipelineId={id} pipelineSlug={pipeline.slug} actions={<PipelineToolbar />} />
      <PipelineEditor pipelineId={id} sandboxEnabled={sandboxStepsEnabled()} />
    </div>
  );
}
