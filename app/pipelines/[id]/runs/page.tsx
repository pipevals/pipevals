import { redirect } from "next/navigation";
import { requirePipeline } from "@/lib/api/auth";
import { AppHeader } from "@/components/app-header";
import { PipelineSubNav } from "@/components/pipeline/pipeline-sub-nav";
import {
  RunListPageContent,
  TriggerRunButton,
} from "@/components/pipeline/run-list-page-content";
import { RoleInit } from "@/components/role-init";

export default async function RunListPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const result = await requirePipeline(id, { withRole: true });
  if ("error" in result) redirect("/pipelines");

  const { pipeline, session, role } = result;
  return (
    <div className="flex min-h-screen flex-col">
      <RoleInit role={role} />
      <AppHeader user={session.user} />
      <PipelineSubNav
        pipelineId={id}
        pipelineSlug={pipeline.slug}
        actions={
          <TriggerRunButton
            pipelineId={id}
            triggerSchema={pipeline.triggerSchema ?? {}}
          />
        }
      />
      <RunListPageContent pipelineId={id} />
    </div>
  );
}
