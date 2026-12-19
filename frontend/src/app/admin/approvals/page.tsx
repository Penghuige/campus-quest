import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "注册审批 · 智汇华师 管理后台",
  description: "注册审批已停用：新注册学生自动激活，可在用户与账户中管理账号状态",
};

/**
 * Legacy registration-approvals route. Registration approvals are no
 * longer required (new registrations activate immediately, migration
 * 0049 activated existing PENDING_APPROVAL rows). The route stays as a
 * calm notice instead of a dead 404, without firing any admin API.
 */
export default function AdminApprovalsPage() {
  return (
    <>
      <div className="page-head">
        <h1 className="page-title">注册审批</h1>
        <p className="page-subtitle">
          新注册学生已自动激活，无需人工审批
        </p>
      </div>
      <section className="section" aria-label="注册审批说明">
        <div className="panel moderation-panel">
          <h2 className="section-title">注册审批功能已停用</h2>
          <p>
            新注册学生提交后即自动激活，可直接使用平台功能；旧版「注册审批」队列已不再使用。
          </p>
          <p className="field-hint">
            如需要查看账号或调整账号状态（停用 / 封禁 / 恢复），请前往「用户与账户」。
          </p>
          <div className="dialog-actions">
            <Button asChild variant="primary">
              <Link href="/admin/users">前往用户与账户</Link>
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}
