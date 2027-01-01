import { createAuthClient } from "better-auth/react";
import { apiKeyClient } from "@better-auth/api-key/client";

// Only the routes that lib/auth-routes.ts lists answer these calls.
export const authClient = createAuthClient({
  plugins: [apiKeyClient()],
});

export const { signIn, signOut } = authClient;
