import type { Metadata } from "next";

import { StaffProfileView } from "@/features/auth/StaffProfileView";

export const metadata: Metadata = {
  title: "个人信息 · 智汇华师",
  description: "当前登录员工账号的个人信息",
};

/**
 * Teacher profile page (defect #17, QA 2026-10-03): the workspace's
 * own-account view, /me facts only (the shell gates the route on a
 * TEACHER session — students get the workspace guidance, not broken
 * controls). 注册日期 rides MePublic.created_at (since PR #46).
 */
export default function TeacherProfilePage() {
  return (
    <>
      <div className="page-head">
        <h1 className="page-title">个人信息</h1>
        <p className="page-subtitle">当前登录员工账号的账号资料、手机绑定与设备管理</p>
      </div>
      <StaffProfileView />
    </>
  );
}
