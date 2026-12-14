import type { Metadata } from "next";

import { MentorsView } from "@/features/mentors/MentorsView";

export const metadata: Metadata = {
  title: "导师库 · 智汇华师",
  description: "浏览校内导师，查看指导方向与认定状态",
};

export default function TeacherMentorsPage() {
  return <MentorsView basePath="/teacher/mentors" />;
}
