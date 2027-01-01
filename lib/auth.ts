import { createAuth } from "./create-auth";
import { db } from "./db";

const secret = process.env.BETTER_AUTH_SECRET;
if (!secret || secret.length < 32) {
  throw new Error(
    "BETTER_AUTH_SECRET must be set and at least 32 characters long. " +
      "Generate one with: openssl rand -base64 32",
  );
}

export const auth = createAuth(db, {
  secret,
  passwords: process.env.NODE_ENV !== "production",
});

export type Session = typeof auth.$Infer.Session;
