import type { Metadata } from "next";

import { MentorProfileEditor } from "@/features/mentors/MentorProfileEditor";

export const metadata: Metadata = {
  title: "我的导师档案 · 智汇华师",
  description: "维护导师公开档案并提交认定",
};

export default function TeacherMentorProfilePage() {
  return (
    <>
      <div className="page-head">
        <h1 className="page-title">我的导师档案</h1>
        <p className="page-subtitle">填写公开的指导信息，提交后由管理员认定</p>
        <p className="field-hint">
          公开档案不包含手机号、邮箱或工号；审核通过后学生可在导师库查看。
        </p>
      </div>
      <MentorProfileEditor />
    </>
  );
}
