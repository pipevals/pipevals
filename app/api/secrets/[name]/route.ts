import { NextResponse } from "next/server";
import {
  badRequest,
  requireSecretsAccess,
  secretsErrorResponse,
  validateSecretValue,
} from "@/lib/api/secrets";
import { readJson } from "@/lib/api/body";
import { deleteSecret, updateSecret } from "@/lib/secrets/store";

type RouteParams = { params: Promise<{ name: string }> };

const notFound = (name: string) =>
  NextResponse.json({ error: `Secret ${name} not found` }, { status: 404 });

export async function PUT(request: Request, { params }: RouteParams) {
  const { name } = await params;
  const access = await requireSecretsAccess(true);
  if ("error" in access) return access.error;

  const json = await readJson(request);
  if ("error" in json) return json.error;
  const { body } = json;
  const invalid = validateSecretValue(body?.value);
  if (invalid) return badRequest(invalid);

  try {
    const secret = await updateSecret(access.organizationId, name, body.value);
    return secret ? NextResponse.json(secret) : notFound(name);
  } catch (error) {
    return secretsErrorResponse(error);
  }
}

export async function DELETE(_request: Request, { params }: RouteParams) {
  const { name } = await params;
  const access = await requireSecretsAccess(true);
  if ("error" in access) return access.error;

  return (await deleteSecret(access.organizationId, name))
    ? new NextResponse(null, { status: 204 })
    : notFound(name);
}
