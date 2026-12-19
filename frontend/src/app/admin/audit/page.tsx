import type { Metadata } from "next";

import { AuditLogSearch } from "@/features/admin/AuditLogSearch";

export const metadata: Metadata = {
  title: "审计日志 · 智汇华师 管理后台",
  description: "只读审计检索（按关键词 / 操作 / 操作者 / 目标 / 时间范围过滤）",
};

/**
 * Admin audit page (spec §30): the read-only, filterable audit page.
 * The anonymous-identity reveal deliberately does not live here — it
 * stays in the community moderation context's explicit dialog.
 */
export default function AdminAuditPage() {
  return (
    <>
      <div className="page-head">
        <h1 className="page-title">审计日志</h1>
        <p className="page-subtitle">
          全平台审计记录的只读检索：支持关键词模糊匹配、精确条件与时间范围筛选
        </p>
      </div>
      <AuditLogSearch />
    </>
  );
}
