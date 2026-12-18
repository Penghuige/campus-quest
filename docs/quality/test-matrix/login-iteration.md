# 登录页迭代（owner 四项反馈） 规约-测试对账矩阵

> 建立日期：2026-10-17 · 域：注册即登录/staff 记住设备重登/免码提示条探测/cookie-only 免码腿/员工绑定手机/员工手机码登录
> 覆盖章节：§5 | docs/superpowers/specs/2026-10-15-v1.1-experience-and-administration-design.md#§2
> 方法论：`campusquest-test-process` skill 规约对账节；**预期列先于测试检索落笔**。
> 规约来源：owner 2026-10-17 登录页四项反馈 + 前端契约直连冻结记录（2026-10-17 跨会话），基线 spec §5/§5.6/§5.8、V1.1 §2.2 remembered-device 工艺（#87）。

## 对账摘要

| 状态 | 数量 | 明细 |
|---|---|---|
| 已覆盖 | 17 | LI1-LI12, LI17-LI21 |
| 缺口（轻，列出不补） | 0 | — |
| 不匹配 | 0 | — |
| 流程行 | 4 | LI13-LI16（legacy 端点族 2026-10-20 PR-3 退役；语义由 unified-login.md U3/U5/U8/U10/U11/U20 承接） |

## 矩阵

| # | 规则引用 | 预期行为（先于测试写下） | 测试位置（file::test） | 状态 |
|---|---|---|---|---|
| LI1 | ④ 注册即登录 | POST /auth/register 201 body=`{user: UserPublic, tokens: TokenPairResponse}` 包络；tokens=登录同款（access/csrf/token_type，refresh 永不进 body） | `tests/integration/identity/test_register_auto_login_api.py::test_register_answers_envelope_with_usable_session` | 已覆盖 |
| LI2 | ④ cookie 集 | 注册响应 Set-Cookie 集=登录路径（refresh_token+csrf_token+cq_shell），新注册 ACTIVE 也发（注册即登录直进） | `tests/integration/identity/test_register_auto_login_api.py::test_register_answers_envelope_with_usable_session`（set-cookie 断言） | 已覆盖 |
| LI3 | ④ 即用会话 | 注册响应的 access_token 直接可用：GET /me 200 且 status=ACTIVE（2026-12-18 关闭注册审批；消除注册即登录撞 60s 短信冷却） | `tests/integration/identity/test_register_auto_login_api.py::test_register_answers_envelope_with_usable_session`（/me 断言） | 已覆盖 |
| LI4 | ② remember_device | StaffLoginRequest 增 remember_device（缺省 false 行为不变）；勾选+完整登录成功→Set-Cookie cq_staff_device 30 天 | 退役（PR-3：/auth/staff/login 路由下线；语义新门=unified-login U10 密码腿 cookie honoring+challenge 族） | 已退役 |
| LI5 | ② 空码重登 | totp_code 空串/缺省等价：空码+有效 cq_staff_device（绑本人）→密码对即完整登录（cookie=第二因子，同 email-code ADMIN 腿语义）+cookie 恒续签轮换 | 退役（PR-3；新门=U10 密码腿直落 authenticated） | 已退役 |
| LI6 | ② 防枚举 | 空码+无 cookie/过期 cookie→uniform AUTHENTICATION_REQUIRED，错误体与错密码完全一致（除 request_id）；setup-required 信号不泄露 | 退役（PR-3；新门=U10 密码腿直落 authenticated，TOTP 已关闭） | 已退役 |
| LI7 | ③ 探测命中 | GET /auth/mobile-code/remembered：cookie 绑 STUDENT（ACTIVE 或 PENDING_APPROVAL）且有绑定手机→200 `{phone_masked}`（mask_phone 家族：E.164 前3+****+后4）；掩码=绑定用户手机（行绑 user.id） | 退役（PR-3：GET /auth/mobile-code/remembered 下线；新门=GET /auth/challenge/remembered，unified-login U7+PENDING 受众 #120 钉） | 已退役 |
| LI8 | ③ 探测恒 204 | 无 cookie/未知值/过期/绑 staff→恒 204 空体（存在性永不作答；staff 绑定在学生登录页不渲染 banner） | 退役（PR-3；新门=U7/U8 非 banner 形恒 204） | 已退役 |
| LI9 | ③ cookie-only 腿 | POST /auth/mobile-code/verify 空体 {}+cookie→200 TokenPairResponse+新 30 天 cookie（#87 恒续签轮换，device 行直定位 user，掩码不可逆无全号）；空体无 cookie→uniform 400 MOBILE_CODE_INVALID | 退役（PR-3：verify 腿下线；新门=空体 /auth/challenge/verify，U7 学生腿+U8 ADMIN 空体直落 authenticated+PENDING 受众钉） | 已退役 |
| LI10 | ① bind 挑战 | POST /me/phone/bind（staff 专属）：E.164 归一+uq 预检在前（已占→409 PHONE_ALREADY_BOUND 且零 SMS）+PHONE_BIND 挑战（60s 冷却/5 次/HMAC） | `tests/integration/identity/test_staff_phone_bind_api.py::test_teacher_binds_phone_with_audit` / `::test_taken_phone_is_a_conflict_before_any_sms` / `::test_resend_inside_cooldown_is_429` | 已覆盖 |
| LI11 | ① bind 确认 | confirm{challenge_id,code}→phone_e164 落库（FOR UPDATE 锁+IntegrityError→409）+审计 PHONE_BOUND（after_snapshot 仅掩码，G11） | `tests/integration/identity/test_staff_phone_bind_api.py::test_teacher_binds_phone_with_audit`（审计行断言） | 已覆盖 |
| LI12 | ① bind 权限 | 学生 403（注册手机结构性，改绑走原 change 流）；service 层 backstop 同拒 | `tests/integration/identity/test_staff_phone_bind_api.py::test_student_is_refused_the_bind_surface` | 已覆盖 |
| LI13 | ① staff 码防枚举 | POST /auth/staff/mobile-code/request 恒 202 {}：仅 phone 绑 ACTIVE TEACHER/ADMIN 才真发码；绑学生/未知号静默（冷却仍武装） | `tests/integration/identity/test_staff_mobile_code_login_api.py::test_student_bound_phone_is_202_but_silent` | 流程行（**已被取代**：legacy staff 码流端点族随 PR-3 退役，本行语义在统一挑战族的承接见 `unified-login.md` U3/U5/U8/U10/U11/U20；checker 2026-10-25 名称级校验捕获本行陈旧引用后改判） |
| LI14 | ① TEACHER 一步 | verify{phone,code}→200 TokenPairResponse（挑战 HMAC/5 次/锁定 guard 同学生工艺） | `tests/integration/identity/test_staff_mobile_code_login_api.py::test_teacher_completes_in_one_step` / `::test_wrong_code_is_the_uniform_invalid` | 流程行（**已被取代**：legacy staff 码流端点族随 PR-3 退役，本行语义在统一挑战族的承接见 `unified-login.md` U3/U5/U8/U10/U11/U20；checker 2026-10-25 名称级校验捕获本行陈旧引用后改判） |
| LI15 | ① ADMIN pending | ADMIN verify→200 {status:"totp_required", pending_token}（不透明 Redis 单用 30 分钟，F1 工艺）；totp 腿 {pending_token, code} 完成→TokenPairResponse | `tests/integration/identity/test_staff_mobile_code_login_api.py::test_admin_gets_pending_totp_leg_and_completes` | 流程行（**已被取代**：legacy staff 码流端点族随 PR-3 退役，本行语义在统一挑战族的承接见 `unified-login.md` U3/U5/U8/U10/U11/U20；checker 2026-10-25 名称级校验捕获本行陈旧引用后改判） |
| LI16 | ① ADMIN 免腿 | ADMIN 空体 verify+有效 cq_staff_device→直答 tokens（cookie 替代码+TOTP 双腿，与②密码重登共享 30 天凭据） | `tests/integration/identity/test_staff_mobile_code_login_api.py::test_admin_with_remembered_device_skips_totp_leg` | 流程行（**已被取代**：legacy staff 码流端点族随 PR-3 退役，本行语义在统一挑战族的承接见 `unified-login.md` U3/U5/U8/U10/U11/U20；checker 2026-10-25 名称级校验捕获本行陈旧引用后改判） |
| LI17 | ① 挑战持久性 | request_staff_code 的 202 前挑战行必须跨连接可见（commit boundary；e2e 抓到的 #101 缺陷回归钉——savepoint 集成形态不可见） | `tests/integration/identity/test_staff_mobile_code_login_api.py::test_request_leaves_the_challenge_durable_across_sessions` | 已覆盖 |
| LI18 | ① 冷却释放 | 发送失败（502）释放 Redis 冷却键：重试不被 429 拦 60s（学生腿同纪律） | `tests/integration/identity/test_staff_mobile_code_login_api.py::test_failed_send_releases_the_cooldown` | 已覆盖 |
| LI19 | 入口·发码即入口 | request 对一切有效形态手机号真发码（去掉无账号静默；畸形号仍静默=形态校验域） | `tests/integration/identity/test_mobile_code_entry_registration.py::test_unregistered_phone_receives_a_code_and_an_entry_token`（发码断言） | 已覆盖 |
| LI20 | 入口·entry token | 码对+无账号→`{status:"unregistered", register_token}`（5 分钟单用：GETDEL 消费、replay 400；在册号仍直答 tokens） | `tests/integration/identity/test_mobile_code_entry_registration.py::test_register_token_is_single_use` / `::test_registered_phone_still_logs_in_directly` | 已覆盖 |
| LI21 | 入口·register | POST /auth/mobile-code/register：学号校验（纯数字 6-20）+唯一（409 USERNAME_ALREADY_EXISTS）→ACTIVE+phone 绑定+{user,tokens} 即登录（2026-12-18 关闭注册审批） | `tests/integration/identity/test_mobile_code_entry_registration.py::test_register_token_mints_a_logged_in_active_account` / `::test_taken_student_number_is_a_conflict` | 已覆盖 |
