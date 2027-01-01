import { NextResponse } from "next/server";
import {
  badRequest,
  requireSecretsAccess,
  secretsErrorResponse,
  validateSecretName,
  validateSecretValue,
} from "@/lib/api/secrets";
import { readJson } from "@/lib/api/body";
import { createSecret, listSecrets, SecretExistsError } from "@/lib/secrets/store";

export async function GET() {
  const access = await requireSecretsAccess(false);
  if ("error" in access) return access.error;

  return NextResponse.json({
    secrets: await listSecrets(access.organizationId),
  });
}

export async function POST(request: Request) {
  const access = await requireSecretsAccess(true);
  if ("error" in access) return access.error;

  const json = await readJson(request);
  if ("error" in json) return json.error;
  const { body } = json;
  const invalid = validateSecretName(body?.name) ?? validateSecretValue(body?.value);
  if (invalid) return badRequest(invalid);

  try {
    const secret = await createSecret(access.organizationId, body.name, body.value, access.userId);
    return NextResponse.json(secret, { status: 201 });
  } catch (error) {
    if (error instanceof SecretExistsError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    return secretsErrorResponse(error);
  }
}
