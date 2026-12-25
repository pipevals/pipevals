import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { requireSessionWithOrg } from "@/lib/api/auth";
import { getDatasetWithItems } from "@/lib/api/datasets";
import { DatasetDetail } from "@/components/dataset/dataset-detail";
import { AppHeader } from "@/components/app-header";
import { RoleInit } from "@/components/role-init";

type Props = { params: Promise<{ id: string }> };

/** One lookup for the page and its title, so the name goes only to the dataset's organization. */
const loadDataset = cache(async (id: string) => {
  const { user, organizationId, role } = await requireSessionWithOrg();
  const dataset = await getDatasetWithItems(id);
  if (!dataset || dataset.organizationId !== organizationId) notFound();
  return { user, role, dataset };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  // Whatever the lookup throws, a redirect, a 404 or an error, is the page's to answer.
  const loaded = await loadDataset(id).catch(() => null);
  return { title: loaded?.dataset.name ?? "Dataset" };
}

export default async function DatasetDetailPage({ params }: Props) {
  const { id } = await params;
  const { user, role, dataset } = await loadDataset(id);

  return (
    <div className="flex min-h-screen flex-col">
      <RoleInit role={role} />
      <AppHeader user={user} />
      <DatasetDetail dataset={dataset} />
    </div>
  );
}
