import Link from "next/link";

const surfaces = [
  {
    href: "/lab/json",
    title: "JSON viewer",
    description:
      "How the run viewer's result panel and the review task show step inputs, outputs and errors.",
  },
  {
    href: "/lab/metrics",
    title: "Metrics page",
    description:
      "How a pipeline's metrics read across runs and eval runs: stat cards, trends and comparisons.",
  },
];

export default function LabIndex() {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <div>
        <h1 className="text-lg font-semibold text-foreground">UI lab</h1>
        <p className="text-sm text-muted-foreground">
          Each page shows the current design first, then the variants, all on
          the same fixture data.
        </p>
      </div>
      <ul className="flex flex-col gap-3">
        {surfaces.map((s) => (
          <li key={s.href}>
            <Link
              href={s.href}
              className="block rounded-md border border-border p-4 hover:bg-muted/40"
            >
              <p className="text-sm font-medium text-foreground">{s.title}</p>
              <p className="text-sm text-muted-foreground">{s.description}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
