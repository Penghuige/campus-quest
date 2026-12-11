"use client";

import { SectionError, SectionSkeleton } from "@/components/ui/sectionStates";
import { useSection } from "@/components/ui/useSection";
import { isApiError } from "@/lib/errors";

import { MentorDetail } from "./MentorDetail";
import { getPublicMentor } from "./mentorApi";

/** Client-side detail loader — the browser carries the session cookie/token. */
export function MentorDetailView({ id }: { id: string }) {
  const { state, retry } = useSection(() => getPublicMentor(id));
  if (state.status === "loading") {
    return (
      <div role="status" aria-label="正在加载导师详情">
        <SectionSkeleton />
      </div>
    );
  }
  if (state.status === "error") {
    if (isApiError(state.error) && state.error.status === 404) {
      return <p className="alert alert-error" role="alert">导师不存在或已停止展示，请返回导师库查看当前导师。</p>;
    }
    if (isApiError(state.error) && state.error.status === 422) {
      return <p className="alert alert-error" role="alert">导师链接无效，请返回导师库重新选择。</p>;
    }
    return <SectionError error={state.error} onRetry={retry} />;
  }
  return <MentorDetail mentor={state.data} />;
}
