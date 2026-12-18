---
name: campusquest-test-process
description: CampusQuest 测试流程契约：改动类型→门禁矩阵、测试工件清单、规约对账矩阵方法论、端口借用与基线纪律。写测试、加特性、动测试基建或准备 PR 证据时使用；不适用于纯文档改动与生产部署操作。
---

# CampusQuest 测试流程

## 改动类型 → 必跑门禁矩阵

| 改动类型 | 静态 | 单测 | 集成 | e2e 电池 | 像素 | 其他 |
|---|---|---|---|---|---|---|
| 后端 app/ 逻辑 | ruff format/check + mypy | ✔ | ✔（真实 PG） | 涉及 e2e 覆盖流时 | — | 触及不变量→并发测试（G15）；改 OpenAPI 面→dump 生成物同 PR |
| 前端 src/ 逻辑 | typecheck + lint + check:css | ✔ | — | 涉及交互语义时 | — | — |
| 前端视觉/CSS/组件 | 同上 | ✔ | — | A 类语义面 | ✔（不重生成基线；例外见下） | 基线重拍仅限字体归一化类且独立 commit + 走查记录 |
| 测试基建自身 | 同所属树 | ✔ | ✔ | 全量 | 全量 | 棘轮/audit/no-skip 自证一轮 |
| 契约工件（schema/snapshot） | 双树全件套 | ✔ | ✔ | ✔ | ✔ | 证据纪律第 4 条：跨树文件跑跨树门禁 |

门禁命令纪律：裸跑 + 显式成功标记；数字出自当轮日志（agent-tooling §13）。

`make pre-push` 是 push 前的本地快速门禁（`.githooks/pre-push` 自动执行，约 30s–2min，无需 stack）：文档真源（docs-check：文档引用、spec 索引状态、QA 表、make 目标）、覆盖率地板方向（ratchet-direction，只升不降）、矩阵的静态列（ruff format/check + mypy、typecheck + lint + check:css）、arch（import-linter + dependency-cruiser）、spec-测试矩阵一致性（check_test_matrix.py）、integration/e2e marker guard（check_test_markers.py：未标 `-m` 标记的测试不会被静默漏跑）、G3 占位符 guard、契约新鲜度（OpenAPI 快照 + 前端 TS 类型）与前端 coverage ratchet；不覆盖后端 coverage ratchet、integration、e2e、像素/axe（需 compose stack，归 `make pre-push-full`/`make release-gate`/CI）。跳过单次推送用 `git push --no-verify`。

## 测试工件清单（G19，特性 PR 同 ship）

唯一清单在 `AGENTS.md` 的「Test artifacts manifest」；不在此复制。自动入口：`make test-matrix`（矩阵自洽）、`make docs-check`（文档真源）、`make ratchet-direction`（地板只升不降）。

## 规约-测试对账矩阵方法论

模板：`docs/quality/test-matrix/points-ledger.md`。纪律：**预期列先于测试检索从 spec 原文推导落笔**；找不到测试=缺口（列出，不补）；测试行为≠预期=不匹配（上报，不擅改——bug 或 spec 缺口由 review 裁定）；裁决类取舍在行内注记。每域一文件；checker：`backend/scripts/check_test_matrix.py`。

## 本地栈借用协议与隔离栈（3000/8000 + 测试库）

默认共享栈下，e2e 电池与像素回归必须用 3000（MinIO CORS 白名单唯一端口，3002 已实证不通）。流程：向 campus reviewer 会话通告"借 3000"→ 其停常驻栈（owner 的 3000 环境）→ 跑电池 → 通告"还" → 其重启栈。**占用共享 campusquest_test@15432 的任何测试跑——包括不经端口的后端直跑（pytest/覆盖率采集/flake 挖掘）——都视同借栈，同样通告-等待-使用**（2026-10-08 起生效：直跑测试与电池并发用库会互相污染证据）。

并行/多 agent 推荐用隔离栈，不再借共享栈：`bash scripts/isolated-stack.sh up <slot>`（slot 1..20，独立 compose project + 端口偏移 + 独立 PG/Redis/MinIO/e2e MinIO/ClamAV，测试库自动迁移），随后 `bash scripts/isolated-stack.sh run <slot> make playwright-e2e`（或任意命令；env 会自动导出 `CQ_E2E_*`、`COMPOSE_PROJECT` 等），结束时 `bash scripts/isolated-stack.sh down <slot>`。隔离栈使用自己的数据库与端口，不占用共享 `campusquest_test@15432`。

## 像素基线纪律

- 默认：**不重生成**——迁移/重构类改动的等价性由 byte-stable 证明
- 重生成仅限：字体归一化类（spec 内 addStyleTag 钉 sans+mono）或产品级视觉变更（owner 批准）
- 重生成必须：清库纪律（TRUNCATE 全表）+ 新旧基线走查（差异归类：逐像素一致/字体度量/内容——**内容差必须查明真因**）+ 独立 commit 记录
- CI 的 visual job 是第二环境证据；字体双端漂移=钉字体解决，禁止调宽容差过关（尺寸不匹配先于比率失败，且容忍度会让门禁失明）

## 覆盖率棘轮

前后端各有地板文件（frontend/coverage-ratchet.json、backend/coverage-ratchet.json）。降覆盖→同 PR 走 `--update`/`coverage:update` 给理由；地板以 CI 实测为准（权威环境），跨环境噪声由 epsilon 吸收（实测漂移 0.1pp → epsilon 0.15）。coverage-ratchet 已进入 `make release-gate` 依赖链（2026-10-10 owner 批准）。

覆盖漂移/flake 排查工具箱（PR #36 先例）：单模块漂移而其余分毫不差 = 单测分支覆盖 flake，非系统噪声。定位法——同一套件 N 轮独立 `COVERAGE_FILE` 运行 + coverage json 差分，找出偶走偶不走的分支；修法——确定性单测钉住该契约的全形态（不靠竞态运气拿覆盖），源码不动。

**async 行归类缺陷（B 项专项，2026-10-17 定案）**：SQLAlchemy AsyncSession 走 greenlet 桥接同步 core；`[tool.coverage.run]` 未声明 `concurrency = ["greenlet", "thread"]` 时，tracer 的 arc 记账在 greenlet 切换处跨 frame——await 行的 arc 落到 SQLAlchemy 内部行号（越界 arc），报告层静默丢弃后物理执行过的行被记 missing（#88/#91/#95 等四发作）。修复=配置声明（已落 pyproject）；`coverage_ratchet.py` 的越界 arc 护栏（`_undeclared_concurrency_signatures`）在数据带此指纹时拒绝比对并直接红。新增并发库（gevent/eventlet/multiprocessing）时同理必须声明，护栏会兜底报错。

**发码/挑战类 service 的跨连接持久性断言（#85+#101 二犯制度，2026-10-17）**：request 类方法（短信/邮箱码、OTP 挑战）的 202 前必须落 commit（挑战行跨连接可见）；**savepoint harness 的集成测试看不见该缺陷**（同事务内未提交行可读=假绿），只有 e2e 真形态能抓——晚一层。新写此类 service 测试**必带一条生产式会话断言**：`AsyncSession(db_engine)` 独立会话跑 request→另开新会话 SELECT 挑战行存在（先例：`test_staff_mobile_code_login_api.py::test_request_leaves_the_challenge_durable_across_sessions`；注意真提交行的 cleanup 责任在测试自己）。
