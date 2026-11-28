// Realistic data for the UI lab (/lab). Shapes match what the app stores:
// step results from the walker, MetricRunEntry from /runs/metrics, and the
// eval-run points the metrics dashboard derives. Deterministic, so screenshots
// of the lab are stable.

import type { MetricRunEntry } from "@/lib/pipeline/types/metrics";
import type { EvalRunDataPoint } from "@/components/pipeline/metrics-dashboard";

// --- Step results (the run viewer's result panel) ---

const aiUsage = {
  inputTokens: 412,
  inputTokenDetails: {
    noCacheTokens: 412,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  },
  outputTokens: 168,
  outputTokenDetails: { textTokens: 168, reasoningTokens: 0 },
  totalTokens: 580,
  raw: { prompt_tokens: 412, completion_tokens: 168, total_tokens: 580 },
};

export const triggerPayload = {
  prompt: "What is the capital of Australia, and why was it chosen?",
  expected: "Canberra",
  category: "geography",
  metadata: {
    source: "ci",
    commit: "6ab0d11",
    tags: ["nightly", "geography", "factual"],
  },
};

export const generateOutput = {
  text: "The capital of Australia is **Canberra**.\n\nIt was chosen in 1908 as a compromise between Sydney and Melbourne, the two largest cities, which both wanted to be the capital. The site was picked so that it lay between them, and the city was purpose-built: Walter Burley Griffin and Marion Mahony Griffin won the international design competition in 1912.\n\nParliament first met there in 1927.",
  usage: aiUsage,
  latencyMs: 1693,
};

export const judgeOutput = {
  object: {
    score: 4,
    verdict: "pass",
    reasoning:
      "Correct answer with accurate historical context. It names the 1908 decision and the Griffin design. It doesn't mention that Melbourne hosted Parliament until 1927, which would complete the picture.",
    criteria: { accuracy: 5, relevance: 4, completeness: 3, tone: 4 },
    flags: [],
  },
  usage: {
    ...aiUsage,
    inputTokens: 734,
    outputTokens: 96,
    totalTokens: 830,
    raw: { prompt_tokens: 734, completion_tokens: 96, total_tokens: 830 },
  },
  latencyMs: 1116,
};

export const judgeInput = {
  steps: {
    generate: generateOutput,
    "3f2a6c1e-9b7d-4c2a-8f1e-2d5b7a9c0e41": generateOutput,
  },
  trigger: triggerPayload,
};

export const apiRequestOutput = {
  status: 200,
  body: {
    results: [
      {
        id: "doc_8f2k",
        title: "Canberra — National Capital Authority",
        score: 0.94,
        tags: ["official", "history"],
      },
      {
        id: "doc_1m9x",
        title: "The Griffin plan for Canberra",
        score: 0.81,
        tags: ["architecture"],
      },
      {
        id: "doc_4q7z",
        title: "Australian Federation, 1901",
        score: 0.62,
        tags: ["history"],
      },
    ],
    total: 3,
    next: null,
  },
};

export const metricCaptureOutput = {
  metrics: { accuracy: 0.85, relevance: 0.72, latencyMs: 1693, passed: true },
};

export const conditionOutput = { branch: "pass" };

export const humanReviewOutput = {
  reviews: [
    {
      reviewerId: "ZMUAva7Y1agguqSkZrGlvm0459gd4ULf",
      reviewerIndex: 0,
      scores: {
        accuracy: 4,
        helpfulness: 5,
        notes: "Clear and correct; could cite the 1927 move.",
      },
    },
    {
      reviewerId: "q8Rt2LmN0vXc4bHs6YkPa1JdE3fGi9Ow",
      reviewerIndex: 1,
      scores: { accuracy: 5, helpfulness: 3, notes: "" },
    },
  ],
  scores: { accuracy: 4.5, helpfulness: 4 },
};

export const stepError = {
  name: "DotPathError",
  message:
    'Cannot resolve dot-path "steps.generate.output.text": path not found or value is undefined',
  stack:
    'DotPathError: Cannot resolve dot-path "steps.generate.output.text": path not found or value is undefined\n    at resolveDotPath (node_modules/@pipevals/workflow-walker/dist/core/dot-path.js:21:15)\n    at transformHandler (lib/pipeline/steps/transform.ts:14:21)\n    at async node:judge:handler',
};

/** A large value, to see how each viewer copes with size. */
export const datasetItems = Array.from({ length: 25 }, (_, i) => ({
  id: `item-${String(i + 1).padStart(3, "0")}`,
  prompt: [
    "What is the capital of Australia?",
    "Who wrote 'The Left Hand of Darkness'?",
    "What is the boiling point of water at sea level in Fahrenheit?",
    "Which planet has the most moons?",
    "What does HTTP status 418 mean?",
  ][i % 5],
  expected: [
    "Canberra",
    "Ursula K. Le Guin",
    "212°F",
    "Saturn",
    "I'm a teapot",
  ][i % 5],
  difficulty: ["easy", "medium", "hard"][i % 3],
}));

export interface StepFixture {
  id: string;
  label: string;
  type: string;
  status: "completed" | "failed" | "awaiting_review";
  durationMs: number;
  input: unknown;
  output: unknown;
  error?: unknown;
}

export const stepFixtures: StepFixture[] = [
  {
    id: "generate",
    label: "Generate",
    type: "ai_sdk",
    status: "completed",
    durationMs: 1693,
    input: { steps: {}, trigger: triggerPayload },
    output: generateOutput,
  },
  {
    id: "judge",
    label: "Judge",
    type: "ai_sdk",
    status: "completed",
    durationMs: 1116,
    input: judgeInput,
    output: judgeOutput,
  },
  {
    id: "search",
    label: "Search docs",
    type: "api_request",
    status: "completed",
    durationMs: 384,
    input: { steps: {}, trigger: triggerPayload },
    output: apiRequestOutput,
  },
  {
    id: "review",
    label: "Human review",
    type: "human_review",
    status: "completed",
    durationMs: 3_600_000,
    input: judgeInput,
    output: humanReviewOutput,
  },
  {
    id: "capture",
    label: "Capture metrics",
    type: "metric_capture",
    status: "completed",
    durationMs: 3,
    input: { steps: { judge: judgeOutput }, trigger: triggerPayload },
    output: metricCaptureOutput,
  },
  {
    id: "broken",
    label: "Extract answer",
    type: "transform",
    status: "failed",
    durationMs: 2,
    input: { steps: { generate: generateOutput }, trigger: triggerPayload },
    output: null,
    error: stepError,
  },
];

// --- Metrics (the metrics page) ---

/** Deterministic pseudo-random numbers in [0, 1). */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const rand = seeded(42);
const DAY = 86_400_000;
const START = Date.parse("2026-11-01T09:00:00Z");

const evalRunIds = ["eval-a", "eval-b", "eval-c", "eval-d", "eval-e", "eval-f"];

/** 48 runs over four weeks, quality improving after a prompt change on Nov 14. */
export const metricRuns: MetricRunEntry[] = Array.from(
  { length: 48 },
  (_, i) => {
    const createdAt = new Date(START + i * (DAY * 0.56) + rand() * 3_600_000);
    const improved = createdAt.getTime() > Date.parse("2026-11-14T00:00:00Z");
    const roll = rand();
    const status =
      roll < 0.06 ? "failed" : roll < 0.08 ? "cancelled" : "completed";
    const base = improved ? 0.78 : 0.64;
    const accuracy = Math.min(1, Math.max(0, base + (rand() - 0.5) * 0.25));
    const relevance = Math.min(
      1,
      Math.max(0, base - 0.05 + (rand() - 0.5) * 0.3),
    );
    const judgeScore = Math.round((1 + accuracy * 4) * 10) / 10;
    const generateMs = 900 + Math.round(rand() * 1600);
    const judgeMs = 600 + Math.round(rand() * 900);
    return {
      id: `run-${String(i + 1).padStart(3, "0")}`,
      status,
      createdAt: createdAt.toISOString(),
      durationMs: status === "completed" ? generateMs + judgeMs + 12 : null,
      metrics:
        status === "completed"
          ? {
              accuracy: Math.round(accuracy * 1000) / 1000,
              relevance: Math.round(relevance * 1000) / 1000,
              judgeScore,
              latencyMs: generateMs,
            }
          : {},
      steps: [
        { label: "Generate", durationMs: generateMs },
        { label: "Judge", durationMs: status === "completed" ? judgeMs : null },
        {
          label: "Capture metrics",
          durationMs: status === "completed" ? 3 : null,
        },
      ],
      evalRunId: i >= 12 && i % 6 === 0 ? evalRunIds[(i / 6 - 2) % 6] : null,
    };
  },
);

export const metricNames = ["accuracy", "relevance", "judgeScore", "latencyMs"];

export const evalRunPoints: EvalRunDataPoint[] = [
  {
    evalRunId: "eval-a",
    datasetName: "General Knowledge Prompts",
    date: "2026-11-05T10:00:00Z",
    metrics: {
      accuracy: 0.63,
      relevance: 0.58,
      judgeScore: 3.5,
      latencyMs: 1810,
    },
  },
  {
    evalRunId: "eval-b",
    datasetName: "Support Tickets",
    date: "2026-11-09T10:00:00Z",
    metrics: {
      accuracy: 0.59,
      relevance: 0.61,
      judgeScore: 3.4,
      latencyMs: 2010,
    },
  },
  {
    evalRunId: "eval-c",
    datasetName: "General Knowledge Prompts",
    date: "2026-11-15T10:00:00Z",
    metrics: {
      accuracy: 0.77,
      relevance: 0.71,
      judgeScore: 4.1,
      latencyMs: 1720,
    },
  },
  {
    evalRunId: "eval-d",
    datasetName: "Support Tickets",
    date: "2026-11-19T10:00:00Z",
    metrics: {
      accuracy: 0.74,
      relevance: 0.73,
      judgeScore: 4.0,
      latencyMs: 1890,
    },
  },
  {
    evalRunId: "eval-e",
    datasetName: "General Knowledge Prompts",
    date: "2026-11-23T10:00:00Z",
    metrics: {
      accuracy: 0.81,
      relevance: 0.76,
      judgeScore: 4.2,
      latencyMs: 1650,
    },
  },
  {
    evalRunId: "eval-f",
    datasetName: "Support Tickets",
    date: "2026-11-27T10:00:00Z",
    metrics: {
      accuracy: 0.79,
      relevance: 0.78,
      judgeScore: 4.2,
      latencyMs: 1700,
    },
  },
];
