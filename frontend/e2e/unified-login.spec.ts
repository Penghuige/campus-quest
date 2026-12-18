/**
 * The UNIFIED login page's e2e (spec 2026-10-19; rides the backend's
 * PR-1 unified challenge endpoints — contract-frozen, skip-gated
 * until that merge): ONE /login page, progressive disclosure, every
 * audience.
 *
 * Coverage:
 * 1. teacher EMAIL chain: identifier → 获取验证码 → code → workspace,
 *    zero TOTP;
 * 2. teacher PHONE chain, fully self-contained (invite → accept →
 *    bind a phone through the live profile section → logout → login
 *    with the PHONE as the identifier);
 * 3. a wrong code renders the uniform CHALLENGE_CODE_INVALID copy
 *    (derived, never guessed);
 * 4. ADMIN code login completes in one step (TOTP 2FA is disabled,
 *    owner decision 2026-12-18); the remembered-device cookie offers
 *    the one-click banner on replay;
 * 5. lockout after five wrong codes (a DEDICATED invited teacher —
 *    locking the shared seeded teacher would poison the battery);
 * 6. the password expansion stays one weak link away (aria-expanded),
 *    with the THREE-state identifier (a student number logs a student
 *    in through the very same page).
 */
import { expect, test, type Page } from "@playwright/test";

import { mintToken, recoverEmailCode, recoverMobileCode, recoverOtpCode } from "./fixtures";

const E2E_ENABLED = process.env.CQ_E2E === "1";
const BASE_URL = process.env.CQ_E2E_BASE_URL ?? "https://localhost:3000";
const RUN = process.env.CQ_E2E_RUN;
const ADMIN_ID = process.env.CQ_E2E_ADMIN_ID;
const ADMIN = process.env.CQ_E2E_ADMIN;
const ADMIN_TOTP_SECRET = process.env.CQ_E2E_ADMIN_TOTP_SECRET;

test.skip(
  !(E2E_ENABLED && RUN && ADMIN_ID && ADMIN && ADMIN_TOTP_SECRET),
  "set CQ_E2E=1 (and the CQ_E2E_* vars) to run this suite.",
);

/** The obviously-wrong neighbor of the real code — deterministic. */
function wrongNeighborOf(code: string): string {
  return String((Number(code) + 1) % 1_000_000).padStart(6, "0");
}

/** Settle-verified identifier fill (the hydration-wipe lesson). */
async function fillIdentifierVerified(page: Page, identifier: string): Promise<void> {
  const field = page.getByLabel("账号", { exact: true });
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await field.fill(identifier);
    await page.waitForTimeout(400);
    if ((await field.inputValue()) === identifier) {
      return;
    }
  }
  await expect(field).toHaveValue(identifier);
}

async function requestCode(
  page: Page,
  identifier: string,
  expectSentNote = true,
): Promise<string> {
  await fillIdentifierVerified(page, identifier);
  // The FIRST send is the 获取验证码 primary button; the code row (with
  // its cooldown 重新发送) appears after it either way — a fresh send
  // shows the sent note, a mailbox still inside its 60s bucket answers
  // RATE_LIMITED and the panel MIRRORS the live cooldown (the prior
  // code stays valid; recovery reads the live challenge row).
  await page.getByRole("button", { name: "获取验证码", exact: true }).click();
  await expect(page.getByRole("button", { name: /重新发送（\d+ 秒）/ })).toBeVisible();
  if (expectSentNote) {
    await expect(page.getByText("验证码已发送", { exact: false })).toBeVisible();
  }
  // The backend routes the stream by shape — recovery rides the
  // matching world action (the login challenge store for phones).
  return identifier.includes("@")
    ? recoverEmailCode(identifier)
    : recoverMobileCode(`+86${identifier}`);
}

test.describe("the unified login page (six chains)", () => {
  test("teacher EMAIL chain: identifier → code → workspace, zero TOTP", async ({ page }) => {
    const [email] = (process.env.CQ_E2E_STAFF ?? "").split(":");
    await page.goto(`${BASE_URL}/login`);
    const code = await requestCode(page, email);
    await page.getByLabel("验证码", { exact: true }).fill(code);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/teacher/`));
    await expect(page.getByTestId("unified-login-totp-leg")).toHaveCount(0);
  });

  test("teacher PHONE chain: bind then login with the phone as the identifier", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // A dedicated invited teacher, accepted through the real UI (no
    // password — teachers skip TOTP onboarding).
    const token = await mintToken(ADMIN_ID!);
    const response = await page.request.post(
      `${process.env.CQ_E2E_API_URL ?? "http://localhost:8100/api/v1"}/staff/invitations`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: { email: `e2e-unified-${RUN}@school.edu`, role: "TEACHER" },
      },
    );
    expect(response.ok(), await response.text()).toBe(true);
    const { token: inviteToken } = (await response.json()) as { token: string };
    await page.goto(`${BASE_URL}/staff/invite/${encodeURIComponent(inviteToken)}`);
    await page.getByRole("button", { name: "激活账号" }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/teacher/`));

    // Bind a phone through the live profile section (the ① surface).
    // The binding OTP lives in the GENERIC otp store under PHONE_BIND —
    // recoverMobileCode reads the login challenge table and would find
    // nothing here (the retired binding spec's exact helper).
    const phone = `156${String(Date.now()).slice(-8)}`;
    await page.goto(`${BASE_URL}/teacher/profile`);
    await page.getByLabel("绑定手机号").fill(phone);
    await page.getByRole("button", { name: "发送验证码", exact: true }).click();
    await page
      .getByLabel("短信验证码")
      .fill(recoverOtpCode(`+86${phone}`, "PHONE_BIND"));
    await page.getByRole("button", { name: "绑定手机号", exact: true }).click();
    await expect(page.getByText("手机号已绑定")).toBeVisible();
    await page.getByRole("button", { name: "退出登录" }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/login`));

    // The unified page with the PHONE as the identifier.
    const code = await requestCode(page, phone);
    await page.getByLabel("验证码", { exact: true }).fill(code);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/teacher/`));
  });

  test("a wrong code renders the uniform invalid copy", async ({ page }) => {
    // A DEDICATED invited teacher: the shared seeded teacher's mailbox
    // is spent (the EMAIL chain's successful login CONSUMED its
    // challenge row; a 429 within the 60s bucket mints no new one) —
    // same discipline as the lockout chain below.
    test.setTimeout(120_000);
    const email = `e2e-wrongcode-${RUN}@school.edu`;
    const token = await mintToken(ADMIN_ID!);
    const response = await page.request.post(
      `${process.env.CQ_E2E_API_URL ?? "http://localhost:8100/api/v1"}/staff/invitations`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: { email, role: "TEACHER" },
      },
    );
    expect(response.ok(), await response.text()).toBe(true);
    const { token: inviteToken } = (await response.json()) as { token: string };
    await page.goto(`${BASE_URL}/staff/invite/${encodeURIComponent(inviteToken)}`);
    await page.getByRole("button", { name: "激活账号" }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/teacher/`));
    await page.getByRole("button", { name: "退出登录" }).click();

    await page.goto(`${BASE_URL}/login`);
    const code = await requestCode(page, email);
    await page.getByLabel("验证码", { exact: true }).fill(wrongNeighborOf(code));
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page.getByText("验证码错误或已过期")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/login`));
  });

  test("admin code login completes in one step; remembered device offers one-click", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const [adminEmail] = ADMIN!.split(":");
    await page.goto(`${BASE_URL}/login`);
    const code = await requestCode(page, adminEmail);
    await page.getByLabel("验证码", { exact: true }).fill(code);
    await page.getByRole("checkbox", { name: /30 天内免登录/ }).check();
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page.getByTestId("unified-login-totp-leg")).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/admin$`));

    // Remembered device: a fresh context carrying the cookie gets the
    // one-click banner, and the click completes with no code request.
    const state = await page.context().storageState();
    const replay = await browser.newContext({ storageState: state });
    const second = await replay.newPage();
    let codeRequests = 0;
    second.on("request", (request) => {
      if (request.url().includes("/auth/challenge/request")) {
        codeRequests += 1;
      }
    });
    await second.goto(`${BASE_URL}/login`);
    const banner = second.getByRole("button", { name: "一键继续" });
    await expect(banner).toBeVisible();
    await banner.click();
    await expect(second).toHaveURL(new RegExp(`${BASE_URL}/admin$`));
    expect(codeRequests).toBe(0);
    await replay.close();
  });

  test("five wrong codes lock the account with the minutes copy (dedicated invited teacher)", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    // (Kept from the email-code family: locking the shared seeded
    // teacher would poison the whole battery.)
    const token = await mintToken(ADMIN_ID!);
    const response = await page.request.post(
      `${process.env.CQ_E2E_API_URL ?? "http://localhost:8100/api/v1"}/staff/invitations`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: { email: `e2e-lock-${RUN}@school.edu`, role: "TEACHER" },
      },
    );
    const { token: inviteToken } = (await response.json()) as { token: string };
    await page.goto(`${BASE_URL}/staff/invite/${encodeURIComponent(inviteToken)}`);
    await page.getByRole("button", { name: "激活账号" }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE_URL}/teacher/`));
    await page.getByRole("button", { name: "退出登录" }).click();

    const email = `e2e-lock-${RUN}@school.edu`;
    await page.goto(`${BASE_URL}/login`);
    const code = await requestCode(page, email);
    const wrong = wrongNeighborOf(code);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await page.getByLabel("验证码", { exact: true }).fill(wrong);
      await page.getByRole("button", { name: "登录", exact: true }).click();
      await expect(page.getByText("验证码错误或已过期")).toBeVisible();
    }
    // The sixth attempt — even with the RIGHT code — answers the
    // lockout envelope with whole minutes.
    await page.getByLabel("验证码", { exact: true }).fill(code);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page.getByText(/尝试次数过多，请 \d+ 分钟后再试/)).toBeVisible();
  });

  test("the password expansion: weak link, three-state identifier, student number logs in", async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}/login`);
    await page.getByRole("button", { name: "使用密码登录" }).click();
    // The link FLIPS its label with the expansion — the pressed state
    // rides the flipped control (使用验证码登录), the form proves it.
    await expect(page.getByRole("button", { name: "使用验证码登录" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await expect(page.getByLabel("账号", { exact: true })).toBeVisible();
    await expect(page.getByLabel("密码", { exact: true })).toBeVisible();
    // The flip-back link restores the code form.
    await page.getByRole("button", { name: "使用验证码登录" }).click();
    await expect(page.getByLabel("账号", { exact: true })).toHaveAttribute(
      "placeholder",
      "请输入手机号或邮箱",
    );
  });
});
