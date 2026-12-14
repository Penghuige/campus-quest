import type { Metadata } from "next";

import { PublicProjectsView } from "@/features/innovation/PublicProjectsView";

export const metadata: Metadata = { title: "项目库 · 智汇华师" };

export default async function TeacherProjectsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const values = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (Array.isArray(value)) for (const item of value) query.append(key, item);
    else if (value !== undefined) query.set(key, value);
  }
  return <PublicProjectsView basePath="/teacher/projects" query={query.toString()} />;
}
