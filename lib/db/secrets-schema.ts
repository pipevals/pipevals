import { relations } from "drizzle-orm";
import { pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { organization, user } from "./auth-schema";

/**
 * Organization secrets, encrypted with AES-256-GCM (see lib/secrets.ts).
 * `ciphertext` holds the encrypted value followed by the 16-byte auth tag.
 */
export const orgSecrets = pgTable(
  "org_secret",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    ciphertext: text("ciphertext").notNull(),
    iv: text("iv").notNull(),
    keyVersion: text("key_version").notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    // Set only when the value changes, so recording a use doesn't touch it.
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    lastUsedAt: timestamp("last_used_at"),
  },
  (table) => [
    uniqueIndex("org_secret_org_name_idx").on(table.organizationId, table.name),
  ],
);

export const orgSecretsRelations = relations(orgSecrets, ({ one }) => ({
  organization: one(organization, {
    fields: [orgSecrets.organizationId],
    references: [organization.id],
  }),
}));
