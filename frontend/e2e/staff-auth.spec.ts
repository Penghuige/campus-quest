/**
 * CampusQuest staff auth e2e — staff invitation acceptance and password /
 * email-code login. TOTP 2FA is disabled (owner decision 2026-12-18):
 * accepting an invitation or logging in lands on the role workspace in
 * one step for both TEACHER and ADMIN.
 *
 * Every test below is skipped unless CQ_E2E=1, so importing the file can
 * never depend on a live backend during ordinary development.
 *
 * Environment contract (defaults work against local dev servers):
 * - CQ_E2E=1                 enable the suite (required);
 * - CQ_E2E_BASE_URL          frontend origin   (default https://localhost:3000);
 * - CQ_E2E_API_URL           backend API root  (default http://localhost:8000/api/v1);
 * - CQ_E2E_RUN / CQ_E2E_ADMIN_ID — the seeded world's contract
 *                            (e2e/global-setup.ts): the invitation is
 *                            minted through the REAL admin API with a
 *                            freshly minted admin bearer (the 15-min token
 *                            TTL), and the invited email is run-prefixed so
 *                            teardown can sweep the accepted account.
 */
import { expect, request, test, type APIRequestContext } from "@playwright/test";

import { mintToken } from "./fixtures";

const E2E_ENABLED = process.env.CQ_E2E === "1";
const BASE_URL = process.env.CQ_E2E_BASE_URL ?? "https://localhost:3000";
const API_URL = process.env.CQ_E2E_API_URL ?? "http://localhost:8000/api/v1";
const RUN = process.env.CQ_E2E_RUN;
const ADMIN_ID = process.env.CQ_E2E_ADMIN_ID;

test.skip(
  !E2E_ENABLED,
  "set CQ_E2E=1 (and the CQ_E2E_* URLs) to run this suite.",
);

const worldReady = RUN !== undefined && ADMIN_ID !== undefined;
test.skip(
  !worldReady,
  "invitation flow needs the seeded world (CQ_E2E_RUN + CQ_E2E_ADMIN_ID); Plan 10's global setup provides both.",
);

test.describe("staff invitation acceptance (brief step 1)", () => {
  let api: APIRequestContext;

  test.beforeAll(async () => {
    // The module-level `request` factory (the E1-recorded fix for the
    // old `test.request` misuse).
    api = await request.newContext({ baseURL: BASE_URL });
  });

  test.afterAll(async () => {
    await api.dispose();
  });

  /** Mint one single-use invitation through the REAL admin API (the
   * route lives at /api/v1/staff/invitations — the identity admin
   * router's full-path convention). */
  async function freshInvitationToken(
    email: string,
    role: "TEACHER" | "ADMIN" = "TEACHER",
  ): Promise<string> {
    const response = await api.post(`${API_URL}/staff/invitations`, {
      headers: { Authorization: `Bearer ${mintToken(ADMIN_ID!)}` },
      data: { email, role },
    });
    expect(
      response.ok(),
      `invitation minting failed (${response.status()}): ${await response.text()}`,
    ).toBe(true);
    const body = (await response.json()) as { token: string };
    expect(typeof body.token, "the API returns the one-time {token}").toBe("string");
    return body.token;
  }

  test("admin invite -> password -> lands directly on the admin workspace", async ({ page }) => {
    const email = `e2e-admin-invite-${RUN}@school.edu`;
    const token = await freshInvitationToken(email, "ADMIN");
    await page.goto(`${BASE_URL}/staff/invite/${encodeURIComponent(token)}`);

    // Password step: repeat field is mandatory on the admin branch.
    await page.getByLabel("设置密码").fill("e2e-correct-horse");
    await page.getByLabel("确认密码").fill("e2e-correct-horse");
    await page.getByRole("button", { name: "激活账号" }).click();

    // TOTP 2FA is disabled: the full session lands on /admin directly.
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/admin$`), {
      timeout: 15_000,
    });
    await expect(page.getByTestId("totp-secret")).toHaveCount(0);
    await expect(page.getByRole("list", { name: "恢复代码" })).toHaveCount(0);
  });

  test("admin password login with remember-device; logout then one-click continues", async ({
    page,
  }) => {
    const email = `e2e-admin-remember-${RUN}@school.edu`;
    const token = await freshInvitationToken(email, "ADMIN");
    await page.goto(`${BASE_URL}/staff/invite/${encodeURIComponent(token)}`);
    await page.getByLabel("设置密码").fill("e2e-correct-horse");
    await page.getByLabel("确认密码").fill("e2e-correct-horse");
    await page.getByRole("button", { name: "激活账号" }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/admin$`), {
      timeout: 15_000,
    });

    // Logout, then log in with the remembered-device checkbox: one step.
    await page.getByRole("button", { name: "退出登录" }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/login`));
    await page.getByRole("button", { name: "使用密码登录" }).click();
    await page.getByLabel("账号", { exact: true }).fill(email);
    await page.getByLabel("密码").fill("e2e-correct-horse");
    await page.getByRole("checkbox", { name: /记住此设备 30 天/ }).check();
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page.getByTestId("unified-login-totp-leg")).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/admin$`));

    // Logout again: the remembered-device banner offers one-click continue.
    await page.getByRole("button", { name: "退出登录" }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/login`));
    const banner = page.getByRole("button", { name: "一键继续" });
    await expect(banner).toBeVisible();
    await banner.click();
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/admin$`));
  });

  test("teacher invite: optional password, straight into the workspace (V1.1 §2.3)", async ({ page }) => {
    const token = await freshInvitationToken(`e2e-teacher-invite-${RUN}@school.edu`);
    await page.goto(`${BASE_URL}/staff/invite/${encodeURIComponent(token)}`);

    // The password is OPTIONAL for teachers — leave both fields EMPTY.
    await page.getByRole("button", { name: "激活账号" }).click();

    // No TOTP step anywhere: the accept response's totp_required:false
    // lands the fresh full login directly on the teacher workspace.
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/teacher/`));
    await expect(page.getByTestId("totp-secret")).toHaveCount(0);
    await expect(page.getByRole("list", { name: "恢复代码" })).toHaveCount(0);

    // The staff nickname nudge greets the email-local-part nickname
    // (the auto shape's staff arm — the student arm rides the nudge
    // spec's registration flow).
    await expect(page.getByText("把昵称改成好认的名字吧")).toBeVisible();
  });

  test("admin invite and email-code login both land on the ADMIN workspace (hot-fix pin)", async ({
    page,
  }) => {
    // The hot-fix regression pin (owner bug 2026-10-16): an ADMIN must
    // land on /admin — never the teacher queue — from invitation
    // acceptance and from the email-code login path.
    const invitedEmail = `e2e-admin-invite-land-${RUN}@school.edu`;
    const token = await freshInvitationToken(invitedEmail, "ADMIN");
    await page.goto(`${BASE_URL}/staff/invite/${encodeURIComponent(token)}`);
    await page.getByLabel("设置密码").fill("e2e-correct-horse");
    await page.getByLabel("确认密码").fill("e2e-correct-horse");
    await page.getByRole("button", { name: "激活账号" }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/admin$`), {
      timeout: 15_000,
    });

    await page.getByRole("button", { name: "退出登录" }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/login`));
    await page.getByLabel("账号", { exact: true }).fill(invitedEmail);
    await page.getByRole("button", { name: "获取验证码", exact: true }).click();
    await expect(page.getByRole("button", { name: /重新发送（\d+ 秒）/ })).toBeVisible();
    const { recoverEmailCode } = await import("./fixtures");
    await page.getByLabel("验证码", { exact: true }).fill(recoverEmailCode(invitedEmail));
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page.getByTestId("unified-login-totp-leg")).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/admin$`), {
      timeout: 8_000,
    });
  });

  test("client validation: a too-short password never sends the one-time token", async ({ page }) => {
    await page.goto(`${BASE_URL}/staff/invite/whatever-token`);
    await page.getByLabel("设置密码").fill("short");
    await page.getByLabel("确认密码").fill("short");
    await page.getByRole("button", { name: "激活账号" }).click();
    await expect(page.getByText(/密码长度需为 10-128 个字符/)).toBeVisible();
    // Still on the password step — no request left the browser.
    await expect(page.getByLabel("设置密码")).toBeVisible();
  });

  test("a dead invitation token gets the uniform rejection copy", async ({ page }) => {
    await page.goto(`${BASE_URL}/staff/invite/definitely-not-a-real-token`);
    await page.getByLabel("设置密码").fill("e2e-correct-horse");
    await page.getByLabel("确认密码").fill("e2e-correct-horse");
    await page.getByRole("button", { name: "激活账号" }).click();
    // Uniform for unknown/expired/used — the branch reason never leaks.
    // (.first(): Next's route announcer also carries role=alert.)
    await expect(page.getByRole("alert").first()).toContainText("邀请链接无效或已被使用");
  });
});
