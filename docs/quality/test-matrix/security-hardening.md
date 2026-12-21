# security hardening 规约-测试对账矩阵

> 建立日期：2026-12-21 · 域：安全加固（认证限流、cookie 路径、worker 健康端点权限与部署面）
> 覆盖章节：§33
> 方法论：`campusquest-test-process` skill；**预期列先于测试检索落笔**；缺口列出不补；不匹配上报不擅改。
> 规约来源：spec §33 安全要求；2026-12-20 security hardening 批次。
> 域界：统一登录流程语义由 unified-login.md 承接；本表只对账安全不变量与部署加固。

## 对账摘要

| 状态 | 数量 | 明细 |
|---|---|---|
| 已覆盖 | 3 | SH1-SH3 |
| 缺口 | 0 | — |
| 不匹配 | 0 | — |
| 流程行 | 1 | SH4 |

## 矩阵

| # | 规则引用 | 预期行为（先于测试写下） | 测试位置（file::test） | 状态 |
|---|---|---|---|---|
| SH1 | §33.1 API rate limit | 认证写接口均有应用层限流或显式豁免：挑战 verify 与密码找回三条腿挂账号/IP 双桶；e2e 登录豁免族包含新挑战桶；新增未限流的 auth 写路由被静态守卫拦下 | `tests/unit/test_security_invariants.py::test_auth_mutations_declare_rate_limit_or_exemption` + `tests/unit/integrations/test_e2e_login_relief.py::test_relief_raises_every_login_family_bucket` | 已覆盖 |
| SH2 | §33.1 Secure cookies / CSRF | 每个 `set_cookie` 显式声明 `path=`；remembered-device cookie 写 canonical auth path；logout 同时清 canonical 与 legacy challenge path | `tests/unit/test_security_invariants.py::test_every_set_cookie_declares_explicit_path` + `tests/unit/identity/test_cookie_paths.py::test_device_cookie_uses_canonical_auth_path_and_logout_clears_both_paths` | 已覆盖 |
| SH3 | §33.4 后台权限 | `/health/workers` 需管理员身份 + 管理网段；health 路由闭集分类；Celery ping 探针经组合根注入（core 不 import workers），5s 结果缓存防探针风暴 | `tests/unit/test_security_invariants.py::test_health_routes_are_explicitly_classified` + `tests/unit/test_health.py::test_workers_health_requires_authentication` + `tests/unit/core/test_worker_health.py::test_service_caches_report_within_ttl` | 已覆盖 |
| SH4 | §33.1 Web / 部署面 | 生产镜像剥离 devDependencies；worker 启停/健康脚本拒绝僵尸并优雅等待 SIGTERM；反代文档要求 `FORWARDED_ALLOW_IPS` 与基线安全响应头 | ——（流程行：部署契约见 `frontend/Dockerfile.scnu`、`backend/scnu/*`、`deploy/README.md`；无独立自动化测试） | 流程行 |

## 缺口明细

无。

## 不匹配明细

无。