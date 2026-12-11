import { PublicRecruitmentsView } from "@/features/innovation/PublicRecruitmentsView";
import { recruitmentQuery } from "@/features/innovation/recruitmentQuery";
export const metadata = { title: "正在招募 · 智汇华师" };
export default async function RecruitmentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = recruitmentQuery(await searchParams);
  return <PublicRecruitmentsView query={query} />;
}
