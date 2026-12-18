# Specs 索引（当前有效合同与历史记录）

本目录是 CampusQuest 设计规格与修订案的唯一索引。先读主规格，再按任务读取 active amendment；历史修订只作决策记录，不得覆盖当前行为。

规则：

- 状态取 `Implemented` / `Active amendment` / `Merged (historical)` / `Approved` / `Superseded` / `Proposal`。
- 只有标为 `Active amendment` 的修订可以覆盖主规格对应章节（并必须在头部写明 `Amends` 范围）；其余条目是历史记录。
- 本目录每个 `.md` 规格都必须在下方登记；`make docs-check` 会校验索引完整性与头部状态（禁止残留 `DRAFT — awaiting owner review`）。

| 文件 | 状态 | 说明 / 修订范围 |
|---|---|---|
| `2026-09-19-campusquest-design.md` | Implemented | V1 主规格；旧白名单条款已标注退役；冲突以 active amendment 为准 |
| `2026-09-30-avatar-profile-amendment-proposal.md` | Merged (historical) | PR #20/#21，已实施合并 |
| `2026-09-30-refresh-grace-amendment.md` | Merged (historical) | PR #10；休眠能力，默认关闭 |
| `2026-10-09-document-tasks-amendment.md` | Merged (historical) | 已并入主 spec §10/§10.1/§6.2 |
| `2026-10-12-innovation-talent-design.md` | Merged (historical) | 创新板块四批已合并（#142） |
| `2026-10-15-v1.1-experience-and-administration-design.md` | Active amendment | V1.1 认证/管理/运营修订（V1 spec §5.6/§5.8 等）；§4.3 白名单批量已作废；ADMIN 强制 TOTP 部分被 2026-12-18 修订关闭 |
| `2026-10-16-registration-approval-and-mobile-login-design.md` | Active amendment | 取消学号白名单；PENDING_APPROVAL；手机码登录（V1 spec §5.1/§5.2/§5.6/§5.7/§37.4A/§38.1/§45#1）；注册审批部分被 2026-12-18 修订关闭 |
| `2026-10-16-platform-registry-design.md` | Active amendment | 平台注册表取代平台枚举（V1 spec §7） |
| `2026-10-19-unified-login-design.md` | Approved (implemented) | 统一登录页（已上线；登录语义关联 active amendments；totp_required 两腿被 2026-12-18 修订关闭） |
| `2026-10-23-simplification-design.md` | Approved (implemented) | 简化批（已上线；关联 V1 spec §6.2/§10.1/§12） |
| `2026-10-29-load-testing-design.md` | Approved (implemented) | 压测设计与容量证据（ADR 0001 / capacity report） |
| `2026-12-18-auth-simplification-amendment.md` | Active amendment | 关闭 TOTP 2FA（所有员工单因子直接登录）；关闭注册审批（新注册直接 ACTIVE，迁移 0049 激活存量待审） |
