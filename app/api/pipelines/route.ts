import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  pipelines,
  pipelineNodes,
  pipelineEdges,
  pipelineTemplates,
} from "@/lib/db/pipeline-schema";
import { requireAuth } from "@/lib/api/auth";
import { readJson } from "@/lib/api/body";
import { refuseGraph, templateGraphSchema } from "@/lib/api/graph";
import { getPipelinesForOrg } from "@/lib/api/pipelines";
import { eq, and, or, isNull } from "drizzle-orm";
import { slugify } from "@/lib/slugify";

export async function GET() {
  const authResult = await requireAuth();
  if ("error" in authResult) return authResult.error;

  const result = await getPipelinesForOrg(authResult.organizationId);
  return NextResponse.json(result);
}

const createPipelineSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  description: z.string().nullable().optional(),
  templateId: z.string().optional(),
});

export async function POST(request: Request) {
  const authResult = await requireAuth({ write: true });
  if ("error" in authResult) return authResult.error;
  const { userId, organizationId } = authResult;

  const json = await readJson(request);
  if ("error" in json) return json.error;
  const parsed = createPipelineSchema.safeParse(json.body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  }
  const { name, description, templateId } = parsed.data;
  const baseSlug = slugify(name);

  // If templateId is provided, fetch and verify visibility
  let template: {
    graph: z.infer<typeof templateGraphSchema>;
    triggerSchema: typeof pipelineTemplates.$inferSelect.triggerSchema;
  } | null = null;
  if (templateId) {
    const found = await db.query.pipelineTemplates.findFirst({
      where: and(
        eq(pipelineTemplates.id, templateId),
        or(
          isNull(pipelineTemplates.organizationId),
          eq(pipelineTemplates.organizationId, organizationId),
        ),
      ),
    });
    if (!found) {
      return NextResponse.json({ error: "Template not found" }, { status: 404 });
    }
    const graph = templateGraphSchema.safeParse(found.graphSnapshot);
    if (!graph.success) {
      return NextResponse.json(
        { error: "This template doesn't hold a pipeline that can be used" },
        { status: 400 },
      );
    }
    const { edges } = graph.data;
    // A template can have "" for a step without a name.
    const nodes = graph.data.nodes.map((node) => ({ ...node, slug: node.slug || null }));
    const refusal = refuseGraph(nodes, edges);
    if (refusal) return refusal;
    template = { graph: { nodes, edges }, triggerSchema: found.triggerSchema };
  }

  try {
    const result = await db.transaction(async (tx) => {
      const [pipeline] = await tx
        .insert(pipelines)
        .values({
          name: name.trim(),
          slug: baseSlug,
          description: description ?? null,
          triggerSchema: template?.triggerSchema ?? {},
          organizationId,
          createdBy: userId,
        })
        .returning();

      if (template) {
        const snapshot = template.graph;

        // Build oldId → newId map for nodes
        const idMap = new Map(snapshot.nodes.map((n) => [n.id, crypto.randomUUID()]));

        if (snapshot.nodes.length > 0) {
          await tx.insert(pipelineNodes).values(
            snapshot.nodes.map((n) => ({
              id: idMap.get(n.id),
              pipelineId: pipeline.id,
              type: n.type,
              label: n.label ?? null,
              slug: n.slug,
              config: n.config ?? {},
              positionX: n.positionX,
              positionY: n.positionY,
            })),
          );
        }

        if (snapshot.edges.length > 0) {
          await tx.insert(pipelineEdges).values(
            snapshot.edges.map((e) => {
              const sourceNodeId = idMap.get(e.sourceNodeId);
              const targetNodeId = idMap.get(e.targetNodeId);
              if (!sourceNodeId || !targetNodeId) {
                throw new Error("Template snapshot has dangling edge reference");
              }
              return {
                id: crypto.randomUUID(),
                pipelineId: pipeline.id,
                sourceNodeId,
                sourceHandle: e.sourceHandle ?? null,
                targetNodeId,
                targetHandle: e.targetHandle ?? null,
              };
            }),
          );
        }
      }

      return pipeline;
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const cause =
      err instanceof Error ? (err.cause as Record<string, unknown> | undefined) : undefined;
    const constraint =
      (err as Record<string, unknown>).constraint_name ??
      (err as Record<string, unknown>).constraint ??
      cause?.constraint_name ??
      cause?.constraint;
    if (constraint === "pipeline_slug_org_uidx") {
      return NextResponse.json(
        {
          error: `A pipeline with this slug already exists in this organization`,
        },
        { status: 409 },
      );
    }
    throw err;
  }
}
