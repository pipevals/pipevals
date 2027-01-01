import type { Metadata } from "next";
import { SecretsTable } from "@/components/settings/secrets-table";

export const metadata: Metadata = {
  title: "Secrets",
};

export default function SecretsPage() {
  return (
    <div>
      <div className="mb-6">
        <h1 className="text-lg font-medium">Secrets</h1>
        <p className="text-sm text-muted-foreground">
          Keep tokens and keys out of pipeline definitions. Steps that accept secrets reference them
          as <code className="text-xs">{"{{secrets.NAME}}"}</code>, and the value is only read while
          the step runs.
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          Everybody who can edit a pipeline can use every secret here, and can send its value to an
          address of their choice. So keep only what all of them may know.
        </p>
      </div>
      <SecretsTable />
    </div>
  );
}
