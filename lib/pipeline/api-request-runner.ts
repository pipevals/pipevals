import { FatalError, RetryableError, getStepMetadata } from "workflow";
import type { ApiRequestConfig, StepInput } from "./types";
import {
  DEFAULT_TIMEOUT_MS,
  MAX_REDIRECTS,
  MAX_RESPONSE_BYTES,
  MAX_TIMEOUT_MS,
  MIN_TIMEOUT_MS,
} from "./api-request-limits";
import { fillTemplate } from "./fill-template";
import { fillUrl } from "./fill-url";
import {
  DestinationError,
  RequestTimeoutError,
  ResponseTooLargeError,
  safeFetch,
  type SafeFetchOptions,
} from "./safe-fetch";
import {
  findSecretReferences,
  redactError,
  redactSecrets,
  shieldSecretReferences,
  type ResolvedSecrets,
} from "@/lib/secrets/references";
import { isTooDeep, MAX_JSON_DEPTH } from "@/lib/json-depth";
import { SecretsNotConfiguredError } from "@/lib/secrets/crypto";
import { resolveSecrets, SecretNotFoundError } from "@/lib/secrets/store";

const MAX_RETRY_AFTER_MS = 10 * 60_000;

export interface StepAttempt {
  stepId?: string;
  attempt: number;
  maxAttempts: number;
}

/** The current Workflow step's id and attempt, or a single attempt outside a step. */
export function currentAttempt(): StepAttempt {
  try {
    const { stepId, attempt, maxAttempts } = getStepMetadata();
    return { stepId, attempt, maxAttempts };
  } catch {
    return { attempt: 1, maxAttempts: 1 };
  }
}

/** `Retry-After` in seconds or as an HTTP date, in milliseconds. */
export function parseRetryAfter(value: string | undefined, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const ms = /^\d+$/.test(value.trim()) ? Number(value) * 1000 : Date.parse(value) - now;
  if (!Number.isFinite(ms)) return undefined;
  return Math.min(Math.max(ms, 0), MAX_RETRY_AFTER_MS);
}

function describeBody(body: unknown, secrets: ResolvedSecrets): string {
  // Redact the parsed body, where an echoed secret looks as it was sent, then
  // the serialized text, where one that came back as several values, such as a
  // list of numbers, shows whole, and only then shorten it: a secret cut in
  // half no longer matches.
  const redacted = redactSecrets(body, secrets);
  const text = redactSecrets(
    typeof redacted === "string" ? redacted : JSON.stringify(redacted),
    secrets,
  );
  return text.length > 500 ? `${text.slice(0, 500)}…` : text;
}

async function loadSecrets(config: ApiRequestConfig): Promise<ResolvedSecrets> {
  // Only references written in the config count. A reference arriving in
  // upstream data is left as text, so data can't ask for a secret.
  const names = findSecretReferences({
    url: config.url,
    headers: config.headers,
    body: config.bodyTemplate,
  });
  if (names.length === 0) return new Map();
  if (!config.organizationId) {
    throw new FatalError("Secrets can only be resolved in a pipeline run");
  }
  try {
    return await resolveSecrets(config.organizationId, names);
  } catch (error) {
    if (error instanceof SecretNotFoundError || error instanceof SecretsNotConfiguredError) {
      throw new FatalError(error.message);
    }
    throw error;
  }
}

/**
 * The API request step: resolves templates and secrets, sends the request
 * through safeFetch, and maps the outcome to Workflow's retry rules.
 */
export async function runApiRequest(
  config: ApiRequestConfig,
  input: StepInput,
  attempt: StepAttempt,
  fetchOptions: Partial<SafeFetchOptions> = {},
): Promise<{ status: number; body: unknown }> {
  const secrets = await loadSecrets(config);
  try {
    const context = { steps: input.steps, trigger: input.trigger };
    const method = config.method;
    const { shielded, reveal } = shieldSecretReferences({
      url: config.url,
      headers: config.headers ?? {},
      body: config.bodyTemplate,
    });
    const fill = (what: string, template: unknown) =>
      reveal(fillTemplate(what, template, context), secrets);

    const url = fillUrl(shielded.url, context, (text) => reveal(text, secrets));

    const headers: Record<string, string> = {};
    const filledHeaders = fill("The request's headers", shielded.headers) as Record<
      string,
      unknown
    >;
    for (const [name, value] of Object.entries(filledHeaders)) {
      if (!name.trim()) continue;
      headers[name] = String(value);
    }
    const has = (name: string) => Object.keys(headers).some((k) => k.toLowerCase() === name);

    let body: string | undefined;
    if (shielded.body && method !== "GET") {
      body = JSON.stringify(fill("The request's body", shielded.body));
      if (!has("content-type")) headers["Content-Type"] = "application/json";
    }
    // Workflow keeps the step id across retries, so an API that honours the
    // header applies a retried request once.
    if (method !== "GET" && attempt.stepId && !has("idempotency-key")) {
      headers["Idempotency-Key"] = attempt.stepId;
    }

    const timeoutMs = Math.min(
      Math.max(config.timeoutMs ?? DEFAULT_TIMEOUT_MS, MIN_TIMEOUT_MS),
      MAX_TIMEOUT_MS,
    );

    let response;
    try {
      response = await safeFetch(
        url,
        { method, headers, body },
        {
          timeoutMs,
          maxBytes: MAX_RESPONSE_BYTES,
          maxRedirects: MAX_REDIRECTS,
          ...fetchOptions,
        },
      );
    } catch (error) {
      if (error instanceof DestinationError || error instanceof ResponseTooLargeError) {
        throw new FatalError(error.message);
      }
      if (error instanceof RequestTimeoutError) {
        throw new RetryableError(error.message);
      }
      throw new RetryableError(
        `Request failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    let responseBody: unknown;
    try {
      responseBody = JSON.parse(response.text);
    } catch {
      responseBody = response.text;
    }
    // Before the redaction, which calls itself for each level.
    if (isTooDeep(responseBody)) {
      throw new FatalError(`The API's answer is nested more than ${MAX_JSON_DEPTH} levels deep`);
    }
    const { status, headersWithheldFrom } = response;
    const failOnErrorStatus = config.failOnErrorStatus !== false;
    const source = headersWithheldFrom
      ? `. The answer came from ${headersWithheldFrom}, where a redirect led and the step's headers were not sent`
      : "";
    const message = `API request failed with status ${status}${source}: ${describeBody(responseBody, secrets)}`;

    if (status === 429 || status >= 500) {
      const lastAttempt = attempt.attempt >= attempt.maxAttempts;
      if (failOnErrorStatus || !lastAttempt) {
        const retryAfter = parseRetryAfter(response.headers["retry-after"]);
        throw new RetryableError(message, retryAfter === undefined ? undefined : { retryAfter });
      }
    } else if (status >= 400 && failOnErrorStatus) {
      throw new FatalError(message);
    }

    return { status, body: redactSecrets(responseBody, secrets) };
  } catch (error) {
    throw redactError(error, secrets);
  }
}
