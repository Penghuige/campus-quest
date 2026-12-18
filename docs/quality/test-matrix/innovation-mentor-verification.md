# 导师认定与教师端导师库对账
> 覆盖章节：docs/superpowers/specs/2026-10-12-innovation-talent-design.md#§1（R4 明确导师库为后续阶段，本次为 R5 导师认定扩展）

预期依据 2026-12-06 用户确认方案：教师维护本人导师档案，提交后由管理员认定；通过才进入公开导师库；驳回可修改重投。

| # | 规则 | 预期行为（先于测试写下） | 测试位置（file::test） | 状态 |
|---|---|---|---|---|
| M1 | 教师档案草稿 | 仅 ACTIVE TEACHER 可读写本人档案；新建必须 version=0，旧版本 409；保存不公开 | `tests/integration/innovation/test_mentor_verification.py::test_profile_versions` + `::test_authority_boundaries` | 已覆盖 |
| M2 | 提交与认定 | 提交冻结当前档案版本；同一教师仅一个 PENDING；管理员通过后写入/更新公开投影，学生端导师库可见 | `tests/integration/innovation/test_mentor_verification.py::test_teacher_submits_and_admin_certifies` | 已覆盖 |
| M3 | 驳回与重投 | 驳回必须填写原因；教师可看到原因、修改档案后重新提交；旧审核版本 409 | `tests/integration/innovation/test_mentor_verification.py::test_rejection_comment_and_resubmission` | 已覆盖 |
| M4 | 权限边界 | 学生/管理员不能维护教师档案；教师不能读取管理队列；管理员需管理网络（TOTP 2FA 关闭，2026-12-18）；停用教师拒绝 | `tests/integration/innovation/test_mentor_verification.py::test_authority_boundaries` | 已覆盖 |
| M5 | 审计与并发 | 审计失败时档案/申请/认定均不提交；两个独立连接并发提交只产生一个 PENDING | `tests/integration/innovation/test_mentor_verification.py::test_failed_audit_prevents_every_write` + `::test_concurrent_submissions_leave_one_pending` | 已覆盖 |
| M6 | 数据库不变量 | 状态/版本/驳回原因/审核人与申请人不同、一人一个 PENDING、投影 user_id 与 verified_at 成对 | `tests/integration/innovation/test_mentor_verification.py::test_database_constraints` | 已覆盖 |
| M7 | 公开隐私 | 公开列表/详情不含 user_id、verified_at、手机号或邮箱 | `tests/integration/innovation/test_mentor_verification.py::test_teacher_submits_and_admin_certifies` | 已覆盖 |
| M8 | 契约同步 | API 变更后重生成 OpenAPI 快照与前端类型 | — | 流程行（pre-push 契约新鲜度门禁校验） |
| M9 | 前端状态 | 教师档案表单、管理员认定页；教师端导师库复用学生端组件并切换 basePath；类型检查/静态检查通过 | — | 缺口（G-1）：浏览器 e2e 与 axe 未跑；类型检查与变更文件 ESLint 已通过 |

## 本轮执行证据

- 后端：`tests/integration/innovation/test_mentor_verification.py` 7 passed；邻接回归 `test_owner_qualification.py`、`test_public_talents.py` 同批 40 passed。
- 后端静态检查：ruff format/check 通过；mypy 231 files 通过。
- 前端：`npm run typecheck` 通过；变更文件 ESLint 通过；全量 `test:unit` 仅 `css-guard` 四项因 Windows 符号链接 EPERM 失败（环境限制，与本次改动无关）。
- 未执行：浏览器 e2e、axe、像素基线（按用户要求本轮不生成基线）、覆盖率棘轮更新。

## 缺口明细

- G-1：教师档案提交与管理员认定的浏览器 e2e / axe / 像素基线尚未执行；等用户确认界面后再补，避免先固化石板。

