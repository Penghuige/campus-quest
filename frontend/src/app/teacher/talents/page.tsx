import type { Metadata } from "next";

import { PublicTalentsView } from "@/features/innovation/PublicTalentsView";

export const metadata: Metadata = { title: "人才库 · 智汇华师" };

export default async function TeacherTalentsPage({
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
  return <PublicTalentsView basePath="/teacher/talents" query={query.toString()} />;
}
