# 认证简化修订（关闭 TOTP 2FA 与注册审批）

- **状态**：Active amendment — owner 2026-12-18 决策（“TOTP关掉吧……学生通过这种操作太麻烦了，暂时先不搞”）
- **日期**：2026-12-18
- **Amends**：
  - `2026-09-19-campusquest-design.md` §5.1 注册、§5.6 登录、§5.7 状态、§5.8 Teacher/Admin 账号建立、§30 审计（登录审计动作）、§45 验收口径中关于强制 TOTP 与注册审批的条款；
  - `2026-10-16-registration-approval-and-mobile-login-design.md` §1 注册流、§2 PENDING_APPROVAL 语义（注册落待审、审批队列作为新账号必经路径的部分）；
  - `2026-10-15-v1.1-experience-and-administration-design.md` §2/§3 ADMIN 强制 TOTP 与 ADMIN 邀请接受 pending-TOTP 条款；
  - `2026-10-19-unified-login-design.md` §3.1/§3.2/§4 的 `totp_required` 两腿与 `challenge/totp` 必经路径条款。
- **关联**：`frontend/openapi.snapshot.json`、`frontend/src/lib/api/schema.d.ts`、`backend/alembic/versions/0049_activate_pending_students.py`。

## 1. 决策

当前产品目标是让师生开箱即用、降低维护成本；“暂时先不搞”TOTP 与注册审批。

### 1.1 注册直接 ACTIVE

- `POST /auth/register` 与 `POST /auth/mobile-code/register` 创建的学生账号直接落 `ACTIVE`，不再进入 `PENDING_APPROVAL`；学号白名单保持退役，昵称/可选密码/手机绑定/注册即登录语义不变。
- 迁移 `0049_activate_pending_students` 将存量 `PENDING_APPROVAL` 用户更新为 `ACTIVE`（数据迁移，`downgrade` 不猜回原状态）。
- `PENDING_APPROVAL` 枚举、审批冻结守卫（`APPROVAL_PENDING`）、approve/reject 端点与管理台「注册审批」页保留以兼容历史数据与状态机测试，但新注册不再产生待审账号。

### 1.2 员工 TOTP 2FA 关闭

- 邀请接受：TEACHER 与 ADMIN 都直接获得完整会话（`totp_required: false`，`must_setup_totp: false`），不再要求管理员绑定 TOTP；ADMIN 密码仍必填。
- 登录：
  - 统一密码登录 `/auth/login`：所有员工角色密码正确即 `authenticated`，`totp_required` 不再出现；
  - 邮箱验证码 / 员工手机验证码 / 记住设备空体 verify：全部角色直接签发会话，不再进入 TOTP 腿；
  - 请求体遗留的 `totp_code` 字段保持可选兼容，但不再校验；恢复码不再作为登录因子消费。
- 管理守卫（`require_staff_management_actor` / `require_admin_actor` / `require_active_student_or_staff_management_actor`）及创新板块管理员服务内的显式 `totp_credentials` 检查移除：角色 + `ACTIVE` 即通过。
- 遗留端点 `POST /staff/totp/begin`、`POST /staff/totp/confirm`、`POST /auth/challenge/totp` 保持路由可调用但处于休眠状态（登录不再铸造 pending token）；前端不再自动进入 TOTP 设置或 TOTP 腿。暂时保留休眠代码以降低本次改动风险，后续清理不再兼容时删除。
- 记住设备（`cq_dev_*` 槽 cookie）仍按原语义签发、轮换与一键继续；密码表单文案改为「记住此设备 30 天（本机可一键继续）」。

## 2. 契约与测试工件

- OpenAPI 快照与生成 TS 类型同 PR 再生（路由/模型 docstring 更新进入 `description` 层）。
- 后端：身份集成测试改为断言直接 `ACTIVE` / 直接 `authenticated` / 管理守卫不要求 TOTP；休眠 TOTP 端点用直接种入 pending 凭据保持契约覆盖；创新板块权限边界测试同步。
- 前端：e2e 注册链断言无待审横幅；邀请与登录链断言无 TOTP 步骤；删除过时的 `staff-totp-race` e2e；`staffLogin` 等辅助件去掉 TOTP 等待。
- 规约-测试矩阵：`registration-approval.md`、`identity-rbac.md`、`unified-login.md`、`login-iteration.md`、`audit-log.md`、`submissions-validation.md`、`innovation-owner-qualification.md`、`innovation-operations.md`、`innovation-mentor-verification.md`、`rewards-redemption.md` 同步实际行为。

## 3. 非目标与后续

- 不删除 `totp_credentials` / `recovery_codes` 表、TOTP 原语与前端休眠组件；若未来确认永久放弃，可另开迁移与清理 PR。
- 不改变学生密码/手机码/邮箱码通道、邀请邀请制、审批 API 的存量语义、记住设备槽语义。