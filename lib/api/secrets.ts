import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api/auth";
import { SecretsNotConfiguredError } from "@/lib/secrets/crypto";
import {
  MAX_SECRET_NAME_LENGTH,
  MAX_SECRET_VALUE_BYTES,
  SECRET_NAME,
} from "@/lib/secrets/references";

const MANAGER_ROLES = new Set(["owner", "admin"]);

/** Members may list secret names; only owners and admins may change them. */
export async function requireSecretsAccess(manage: boolean) {
  const result = await requireAuth({ withRole: true });
  if ("error" in result) return result;
  const allowed = manage
    ? MANAGER_ROLES.has(result.role)
    : result.role !== "guest";
  if (!allowed) {
    return {
      error: NextResponse.json(
        { error: "Insufficient permissions" },
        { status: 403 },
      ),
    };
  }
  return result;
}

export function validateSecretName(name: unknown): string | null {
  if (typeof name !== "string" || !SECRET_NAME.test(name)) {
    return "name must start with a capital letter and use only A-Z, 0-9 and _";
  }
  if (name.length > MAX_SECRET_NAME_LENGTH) {
    return `name must be at most ${MAX_SECRET_NAME_LENGTH} characters`;
  }
  return null;
}

export function validateSecretValue(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0) {
    return "value is required";
  }
  if (Buffer.byteLength(value) > MAX_SECRET_VALUE_BYTES) {
    return `value must be at most ${MAX_SECRET_VALUE_BYTES / 1024} KB`;
  }
  return null;
}

export function badRequest(error: string) {
  return NextResponse.json({ error }, { status: 400 });
}

/** Turns a missing or invalid encryption key into a 503. */
export function secretsErrorResponse(error: unknown) {
  if (error instanceof SecretsNotConfiguredError) {
    return NextResponse.json(
      { error: "Secrets are not configured on this deployment" },
      { status: 503 },
    );
  }
  throw error;
}
