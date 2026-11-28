import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { orgSecrets } from "@/lib/db/secrets-schema";
import { decryptSecret, encryptSecret, loadKeys } from "./crypto";

export class SecretNotFoundError extends Error {
  constructor(readonly secretName: string) {
    super(`Secret ${secretName} is not defined in this organization`);
    this.name = "SecretNotFoundError";
  }
}

export class SecretExistsError extends Error {
  constructor(readonly secretName: string) {
    super(`A secret named ${secretName} already exists`);
    this.name = "SecretExistsError";
  }
}

export interface SecretSummary {
  name: string;
  createdAt: Date;
  updatedAt: Date;
  lastUsedAt: Date | null;
}

const summaryColumns = {
  name: orgSecrets.name,
  createdAt: orgSecrets.createdAt,
  updatedAt: orgSecrets.updatedAt,
  lastUsedAt: orgSecrets.lastUsedAt,
};

export function listSecrets(organizationId: string): Promise<SecretSummary[]> {
  return db
    .select(summaryColumns)
    .from(orgSecrets)
    .where(eq(orgSecrets.organizationId, organizationId))
    .orderBy(asc(orgSecrets.name));
}

export async function createSecret(
  organizationId: string,
  name: string,
  value: string,
  createdBy: string,
): Promise<SecretSummary> {
  const encrypted = encryptSecret(organizationId, name, value);
  const [row] = await db
    .insert(orgSecrets)
    .values({ organizationId, name, createdBy, ...encrypted })
    .onConflictDoNothing()
    .returning(summaryColumns);
  if (!row) throw new SecretExistsError(name);
  return row;
}

/** Replaces a secret's value, re-encrypting it with the current key. */
export async function updateSecret(
  organizationId: string,
  name: string,
  value: string,
): Promise<SecretSummary | null> {
  const encrypted = encryptSecret(organizationId, name, value);
  const [row] = await db
    .update(orgSecrets)
    .set({ ...encrypted, updatedAt: new Date() })
    .where(
      and(
        eq(orgSecrets.organizationId, organizationId),
        eq(orgSecrets.name, name),
      ),
    )
    .returning(summaryColumns);
  return row ?? null;
}

export async function deleteSecret(
  organizationId: string,
  name: string,
): Promise<boolean> {
  const rows = await db
    .delete(orgSecrets)
    .where(
      and(
        eq(orgSecrets.organizationId, organizationId),
        eq(orgSecrets.name, name),
      ),
    )
    .returning({ id: orgSecrets.id });
  return rows.length > 0;
}

/**
 * Decrypts the named secrets of an organization and records their use.
 * Only call this inside the step that needs the values.
 */
export async function resolveSecrets(
  organizationId: string,
  names: readonly string[],
): Promise<Map<string, string>> {
  const resolved = new Map<string, string>();
  if (names.length === 0) return resolved;

  const keys = loadKeys();
  const rows = await db
    .select()
    .from(orgSecrets)
    .where(
      and(
        eq(orgSecrets.organizationId, organizationId),
        inArray(orgSecrets.name, [...names]),
      ),
    );
  const byName = new Map(rows.map((r) => [r.name, r]));
  for (const name of names) {
    const row = byName.get(name);
    if (!row) throw new SecretNotFoundError(name);
    resolved.set(name, decryptSecret(organizationId, name, row, keys));
  }

  await db
    .update(orgSecrets)
    .set({ lastUsedAt: new Date() })
    .where(
      inArray(
        orgSecrets.id,
        rows.map((r) => r.id),
      ),
    );
  return resolved;
}
