import { eq, and, isNull } from "drizzle-orm";
import {
  pipelines,
  pipelineNodes,
  pipelineEdges,
  pipelineTemplates,
  datasets,
  datasetItems,
} from "./pipeline-schema";
import type { PipelineNodeType } from "../pipeline/types";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./schema";

/** Any Postgres driver: the app's, or PGlite in tests. */
type SeedDb = PgDatabase<PgQueryResultHKT, typeof schema>;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SeedNode {
  id: string;
  type: PipelineNodeType;
  label: string;
  slug: string | null;
  config: Record<string, unknown>;
  positionX: number;
  positionY: number;
}

interface SeedEdge {
  id: string;
  sourceNodeId: string;
  sourceHandle: string | null;
  targetNodeId: string;
  targetHandle: string | null;
}

export interface SeedPipelineDefinition {
  name: string;
  slug: string;
  description: string;
  triggerSchema: Record<string, unknown>;
  nodes: SeedNode[];
  edges: SeedEdge[];
}

// ---------------------------------------------------------------------------
// AI-as-a-Judge Scoring
// ---------------------------------------------------------------------------

const JUDGE_PROMPT = [
  "You are an expert evaluator. Score the following AI-generated response on two criteria:",
  "",
  "1. Relevance - Does the response directly address the prompt?",
  "2. Coherence - Is the response well-structured, logical, and easy to follow?",
  "",
  "Use a 1-5 scale for each:",
  "- 1: Very poor",
  "- 2: Poor",
  "- 3: Acceptable",
  "- 4: Good",
  "- 5: Excellent",
  "",
  "Prompt: ${trigger.prompt}",
  "",
  "Response to evaluate: ${steps.generator.text}",
].join("\n");

const aiAsAJudge: SeedPipelineDefinition = {
  name: "AI-as-a-Judge Scoring",
  slug: "ai-as-a-judge-scoring",
  description:
    "Generates a response to a prompt, then uses a second LLM call to score it on relevance and coherence (1-5). Demonstrates the most common AI evaluation pattern.",
  triggerSchema: {
    prompt: "",
  },
  nodes: [
    {
      id: "seed-judge-trigger",
      type: "trigger",
      label: "Trigger",
      slug: null,
      config: {},
      positionX: 0,
      positionY: 150,
    },
    {
      id: "seed-judge-generator",
      type: "ai_sdk",
      label: "Generator",
      slug: "generator",
      config: {
        type: "ai_sdk",
        model: "meta/llama-4-scout",
        promptTemplate: "trigger.prompt",
        temperature: 0.7,
      },
      positionX: 300,
      positionY: 150,
    },
    {
      id: "seed-judge-judge",
      type: "ai_sdk",
      label: "Judge",
      slug: "judge",
      config: {
        type: "ai_sdk",
        model: "openai/gpt-4o",
        promptTemplate: JUDGE_PROMPT,
        temperature: 0,
        responseFormat: {
          type: "object",
          properties: {
            relevance: { type: "number" },
            coherence: { type: "number" },
            score: { type: "number" },
            reasoning: { type: "string" },
          },
          required: ["relevance", "coherence", "score", "reasoning"],
          additionalProperties: false,
        },
      },
      positionX: 600,
      positionY: 150,
    },
    {
      id: "seed-judge-metrics",
      type: "metric_capture",
      label: "Metrics",
      slug: "metrics",
      config: {
        type: "metric_capture",
        metrics: {
          relevance: "steps.judge.object.relevance",
          coherence: "steps.judge.object.coherence",
          score: "steps.judge.object.score",
          reasoning: "steps.judge.object.reasoning",
        },
      },
      positionX: 900,
      positionY: 150,
    },
  ],
  edges: [
    {
      id: "seed-judge-e1",
      sourceNodeId: "seed-judge-trigger",
      sourceHandle: null,
      targetNodeId: "seed-judge-generator",
      targetHandle: null,
    },
    {
      id: "seed-judge-e2",
      sourceNodeId: "seed-judge-generator",
      sourceHandle: null,
      targetNodeId: "seed-judge-judge",
      targetHandle: null,
    },
    {
      id: "seed-judge-e3",
      sourceNodeId: "seed-judge-judge",
      sourceHandle: null,
      targetNodeId: "seed-judge-metrics",
      targetHandle: null,
    },
  ],
};

// ---------------------------------------------------------------------------
// Model A/B Comparison
// ---------------------------------------------------------------------------

const COMPARISON_JUDGE_PROMPT = [
  "You are an impartial judge comparing two AI-generated responses to the same prompt.",
  "",
  "Evaluate each response on overall quality (clarity, accuracy, helpfulness, and depth).",
  "",
  "Original prompt: ${trigger.prompt}",
  "",
  "Response A: ${steps.collect_responses.response_a}",
  "",
  "Response B: ${steps.collect_responses.response_b}",
  "",
  "Score each response 1-5 and pick a winner.",
].join("\n");

const modelAbComparison: SeedPipelineDefinition = {
  name: "Model A/B Comparison",
  slug: "model-ab-comparison",
  description:
    "Sends the same prompt to two different models in parallel, then uses a judge to compare and score both responses. Demonstrates pairwise model evaluation.",
  triggerSchema: {
    prompt: "",
  },
  nodes: [
    {
      id: "seed-ab-trigger",
      type: "trigger",
      label: "Trigger",
      slug: null,
      config: {},
      positionX: 0,
      positionY: 200,
    },
    {
      id: "seed-ab-model-a",
      type: "ai_sdk",
      label: "Model A",
      slug: "model_a",
      config: {
        type: "ai_sdk",
        model: "meta/llama-4-scout",
        promptTemplate: "trigger.prompt",
        temperature: 0.7,
      },
      positionX: 300,
      positionY: 75,
    },
    {
      id: "seed-ab-model-b",
      type: "ai_sdk",
      label: "Model B",
      slug: "model_b",
      config: {
        type: "ai_sdk",
        model: "mistral/mistral-small",
        promptTemplate: "trigger.prompt",
        temperature: 0.7,
      },
      positionX: 300,
      positionY: 325,
    },
    {
      id: "seed-ab-collect",
      type: "transform",
      label: "Collect Responses",
      slug: "collect_responses",
      config: {
        type: "transform",
        mapping: {
          response_a: "steps.model_a.text",
          response_b: "steps.model_b.text",
        },
      },
      positionX: 600,
      positionY: 200,
    },
    {
      id: "seed-ab-judge",
      type: "ai_sdk",
      label: "Judge",
      slug: "judge",
      config: {
        type: "ai_sdk",
        model: "openai/gpt-4o",
        promptTemplate: COMPARISON_JUDGE_PROMPT,
        temperature: 0,
        responseFormat: {
          type: "object",
          properties: {
            score_a: { type: "number" },
            score_b: { type: "number" },
            winner: { type: "string" },
            reasoning: { type: "string" },
          },
          required: ["score_a", "score_b", "winner", "reasoning"],
          additionalProperties: false,
        },
      },
      positionX: 900,
      positionY: 200,
    },
    {
      id: "seed-ab-metrics",
      type: "metric_capture",
      label: "Metrics",
      slug: "metrics",
      config: {
        type: "metric_capture",
        metrics: {
          score_a: "steps.judge.object.score_a",
          score_b: "steps.judge.object.score_b",
          winner: "steps.judge.object.winner",
          reasoning: "steps.judge.object.reasoning",
        },
      },
      positionX: 1200,
      positionY: 200,
    },
  ],
  edges: [
    {
      id: "seed-ab-e1",
      sourceNodeId: "seed-ab-trigger",
      sourceHandle: null,
      targetNodeId: "seed-ab-model-a",
      targetHandle: null,
    },
    {
      id: "seed-ab-e2",
      sourceNodeId: "seed-ab-trigger",
      sourceHandle: null,
      targetNodeId: "seed-ab-model-b",
      targetHandle: null,
    },
    {
      id: "seed-ab-e3",
      sourceNodeId: "seed-ab-model-a",
      sourceHandle: null,
      targetNodeId: "seed-ab-collect",
      targetHandle: null,
    },
    {
      id: "seed-ab-e4",
      sourceNodeId: "seed-ab-model-b",
      sourceHandle: null,
      targetNodeId: "seed-ab-collect",
      targetHandle: null,
    },
    {
      id: "seed-ab-e5",
      sourceNodeId: "seed-ab-collect",
      sourceHandle: null,
      targetNodeId: "seed-ab-judge",
      targetHandle: null,
    },
    {
      id: "seed-ab-e6",
      sourceNodeId: "seed-ab-judge",
      sourceHandle: null,
      targetNodeId: "seed-ab-metrics",
      targetHandle: null,
    },
  ],
};

// ---------------------------------------------------------------------------
// Human-in-the-Loop Review
// ---------------------------------------------------------------------------

const humanInTheLoop: SeedPipelineDefinition = {
  name: "Human-in-the-Loop Review",
  slug: "human-in-the-loop-review",
  description:
    "Generates a response to a prompt, then pauses for a human reviewer to score it on accuracy, tone, and helpfulness before capturing metrics. Demonstrates the HITL evaluation pattern.",
  triggerSchema: {
    prompt: "",
  },
  nodes: [
    {
      id: "seed-hitl-trigger",
      type: "trigger",
      label: "Trigger",
      slug: null,
      config: {},
      positionX: 0,
      positionY: 150,
    },
    {
      id: "seed-hitl-generator",
      type: "ai_sdk",
      label: "Generator",
      slug: "generator",
      config: {
        type: "ai_sdk",
        model: "meta/llama-4-scout",
        promptTemplate: "trigger.prompt",
        temperature: 0.7,
      },
      positionX: 300,
      positionY: 150,
    },
    {
      id: "seed-hitl-review",
      type: "human_review",
      label: "Human Review",
      slug: "human_review",
      config: {
        type: "human_review",
        display: {
          Prompt: "trigger.prompt",
          "AI Response": "steps.generator.text",
        },
        rubric: [
          {
            name: "accuracy",
            type: "rating",
            min: 1,
            max: 5,
            label: "Accuracy",
          },
          { name: "tone", type: "rating", min: 1, max: 5, label: "Tone" },
          {
            name: "helpfulness",
            type: "rating",
            min: 1,
            max: 5,
            label: "Helpfulness",
          },
          {
            name: "notes",
            type: "text",
            label: "Notes",
            placeholder: "Any additional feedback...",
          },
        ],
        requiredReviewers: 1,
      },
      positionX: 600,
      positionY: 150,
    },
    {
      id: "seed-hitl-metrics",
      type: "metric_capture",
      label: "Metrics",
      slug: "metrics",
      config: {
        type: "metric_capture",
        metrics: {
          accuracy: "steps.human_review.scores.accuracy",
          tone: "steps.human_review.scores.tone",
          helpfulness: "steps.human_review.scores.helpfulness",
        },
      },
      positionX: 900,
      positionY: 150,
    },
  ],
  edges: [
    {
      id: "seed-hitl-e1",
      sourceNodeId: "seed-hitl-trigger",
      sourceHandle: null,
      targetNodeId: "seed-hitl-generator",
      targetHandle: null,
    },
    {
      id: "seed-hitl-e2",
      sourceNodeId: "seed-hitl-generator",
      sourceHandle: null,
      targetNodeId: "seed-hitl-review",
      targetHandle: null,
    },
    {
      id: "seed-hitl-e3",
      sourceNodeId: "seed-hitl-review",
      sourceHandle: null,
      targetNodeId: "seed-hitl-metrics",
      targetHandle: null,
    },
  ],
};

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

export const seedPipelineDefinitions: SeedPipelineDefinition[] = [
  aiAsAJudge,
  modelAbComparison,
  humanInTheLoop,
];

// ---------------------------------------------------------------------------
// seedTemplates — inserts built-in templates (organizationId = NULL)
// ---------------------------------------------------------------------------

export async function seedTemplates(db: SeedDb) {
  for (const def of seedPipelineDefinitions) {
    // Idempotency: skip if built-in template with this slug already exists
    const existing = await db
      .select({ id: pipelineTemplates.id })
      .from(pipelineTemplates)
      .where(
        and(
          eq(pipelineTemplates.slug, def.slug),
          isNull(pipelineTemplates.organizationId),
        ),
      )
      .limit(1);

    if (existing.length > 0) {
      console.log(`  ⏭ Skipped "${def.name}" (already exists)`);
      continue;
    }

    await db.transaction(async (tx) => {
      const [template] = await tx
        .insert(pipelineTemplates)
        .values({
          name: def.name,
          slug: def.slug,
          description: def.description,
          triggerSchema: def.triggerSchema,
          graphSnapshot: {
            nodes: def.nodes,
            edges: def.edges,
          },
          organizationId: null,
          createdBy: null,
        })
        .returning({ id: pipelineTemplates.id });

      console.log(`  ✔ Created "${def.name}" (${template.id})`);
    });
  }
}

// ---------------------------------------------------------------------------
// Seed Datasets
// ---------------------------------------------------------------------------

export interface SeedDatasetDefinition {
  name: string;
  description: string;
  schema: Record<string, string>;
  items: Record<string, unknown>[];
}

const generalPromptDataset: SeedDatasetDefinition = {
  name: "General Knowledge Prompts",
  description:
    "A diverse set of prompts covering explanation, summarization, creative writing, and reasoning. Compatible with any pipeline that uses a { prompt } trigger schema.",
  schema: { prompt: "" },
  items: [
    { prompt: "Explain quantum computing in simple terms" },
    { prompt: "Summarize the key ideas of stoic philosophy" },
    { prompt: "Write a haiku about debugging code" },
    { prompt: "What are the pros and cons of microservices vs monoliths?" },
    { prompt: "Explain the difference between TCP and UDP to a 10-year-old" },
    { prompt: "List three common logical fallacies with examples" },
    { prompt: "How does photosynthesis work?" },
    {
      prompt:
        "Write a short product description for noise-canceling headphones",
    },
    { prompt: "What causes inflation in an economy?" },
    { prompt: "Compare and contrast REST and GraphQL APIs" },
  ],
};

export const seedDatasetDefinitions: SeedDatasetDefinition[] = [
  generalPromptDataset,
];

// ---------------------------------------------------------------------------
// seedDatasets — inserts seed datasets into an org
// ---------------------------------------------------------------------------

export async function seedDatasets(
  db: SeedDb,
  organizationId: string,
  createdBy: string,
) {
  for (const def of seedDatasetDefinitions) {
    const existing = await db
      .select({ id: datasets.id })
      .from(datasets)
      .where(
        and(
          eq(datasets.name, def.name),
          eq(datasets.organizationId, organizationId),
        ),
      )
      .limit(1);

    if (existing.length > 0) {
      console.log(`  ⏭ Skipped dataset "${def.name}" (already exists)`);
      continue;
    }

    await db.transaction(async (tx) => {
      const [dataset] = await tx
        .insert(datasets)
        .values({
          name: def.name,
          description: def.description,
          schema: def.schema,
          organizationId,
          createdBy,
        })
        .returning({ id: datasets.id });

      if (def.items.length > 0) {
        await tx.insert(datasetItems).values(
          def.items.map((data, index) => ({
            datasetId: dataset.id,
            data,
            index,
          })),
        );
      }

      console.log(
        `  ✔ Created dataset "${def.name}" (${dataset.id}, ${def.items.length} items)`,
      );
    });
  }
}

// ---------------------------------------------------------------------------
// seedPipelines — inserts actual pipelines into an org (used by tests)
// ---------------------------------------------------------------------------

export async function seedPipelines(
  db: SeedDb,
  organizationId: string,
  createdBy: string,
) {
  for (const def of seedPipelineDefinitions) {
    const existing = await db
      .select({ id: pipelines.id })
      .from(pipelines)
      .where(
        and(
          eq(pipelines.slug, def.slug),
          eq(pipelines.organizationId, organizationId),
        ),
      )
      .limit(1);

    if (existing.length > 0) {
      console.log(`  ⏭ Skipped "${def.name}" (already exists)`);
      continue;
    }

    await db.transaction(async (tx) => {
      const [pipeline] = await tx
        .insert(pipelines)
        .values({
          name: def.name,
          slug: def.slug,
          description: def.description,
          triggerSchema: def.triggerSchema,
          organizationId,
          createdBy,
        })
        .returning({ id: pipelines.id });

      if (def.nodes.length > 0) {
        await tx.insert(pipelineNodes).values(
          def.nodes.map((n) => ({
            id: n.id,
            pipelineId: pipeline.id,
            type: n.type,
            label: n.label,
            slug: n.slug,
            config: n.config,
            positionX: n.positionX,
            positionY: n.positionY,
          })),
        );
      }

      if (def.edges.length > 0) {
        await tx.insert(pipelineEdges).values(
          def.edges.map((e) => ({
            id: e.id,
            pipelineId: pipeline.id,
            sourceNodeId: e.sourceNodeId,
            sourceHandle: e.sourceHandle,
            targetNodeId: e.targetNodeId,
            targetHandle: e.targetHandle,
          })),
        );
      }

      console.log(`  ✔ Created "${def.name}" (${pipeline.id})`);
    });
  }
}
