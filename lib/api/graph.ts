import { NextResponse } from "next/server";
import { z } from "zod";
import { pipelineNodeTypeEnum } from "@/lib/db/pipeline-schema";
import { validateGraph, type GraphEdge, type GraphNode } from "@/lib/pipeline/graph-validation";
import { validateNodeSlugs } from "@/lib/pipeline/validate-slugs";

/** A template's copy of a pipeline. */
export const templateGraphSchema = z.object({
  nodes: z.array(
    z.object({
      id: z.string().min(1),
      type: z.enum(pipelineNodeTypeEnum),
      label: z.string().nullable().optional(),
      slug: z.string().nullable().optional(),
      config: z.record(z.string(), z.unknown()).optional(),
      positionX: z.number(),
      positionY: z.number(),
    }),
  ),
  edges: z.array(
    z.object({
      id: z.string().optional(),
      sourceNodeId: z.string(),
      sourceHandle: z.string().nullable().optional(),
      targetNodeId: z.string(),
      targetHandle: z.string().nullable().optional(),
    }),
  ),
});

/** The answer to a request that would store a pipeline that can't run as it is. */
export function refuseGraph(
  nodes: (Omit<GraphNode, "label"> & { label?: string | null; slug?: string | null })[],
  edges: (Pick<GraphEdge, "sourceNodeId" | "targetNodeId"> & Partial<GraphEdge>)[],
): NextResponse | undefined {
  const { valid, errors } = validateGraph(
    nodes.map((node) => ({ ...node, label: node.label ?? undefined })),
    edges.map((edge) => ({ id: "", sourceHandle: null, targetHandle: null, ...edge })),
  );
  if (!valid) {
    return NextResponse.json({ error: "Invalid graph", details: errors }, { status: 400 });
  }

  const slugErrors = validateNodeSlugs(nodes.map(({ id, slug = null }) => ({ id, slug })));
  if (slugErrors.length > 0) {
    return NextResponse.json({ error: "Invalid node slugs", details: slugErrors }, { status: 400 });
  }
}
