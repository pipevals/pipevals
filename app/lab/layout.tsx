import Link from "next/link";
import { notFound } from "next/navigation";

// The UI lab compares design variants on fixture data. It never ships to
// production; previews and local dev can open it.
export default function LabLayout({ children }: { children: React.ReactNode }) {
  if (process.env.VERCEL_ENV === "production") notFound();

  return (
    <div className="min-h-screen bg-background">
      <header className="flex items-center gap-6 border-b border-border px-6 py-3">
        <Link href="/lab" className="text-sm font-semibold text-foreground">
          UI lab
        </Link>
        <nav className="flex gap-4 text-sm text-muted-foreground">
          <Link href="/lab/json" className="hover:text-foreground">
            JSON viewer
          </Link>
          <Link href="/lab/metrics" className="hover:text-foreground">
            Metrics page
          </Link>
        </nav>
        <span className="ml-auto text-xs text-muted-foreground">
          Fixture data · not available on production
        </span>
      </header>
      <main className="px-6 py-6">{children}</main>
    </div>
  );
}
