/**
 * P3-B: cross-browser smoke — Firefox + WebKit ride a deliberately
 * NARROW subset (the trade-off is recorded in the PR: a full
 * three-browser matrix triples CI time for marginal signal — the
 * Chromium full suite remains the behavioral authority; the smoke
 * subset catches engine-level rendering/API breaks where they most
 * likely appear: auth → task discovery → the claim flow's client
 * island → one staff surface).
 *
 * Runs under --project=firefox / --project=webkit ONLY; the default
 * Chromium run collects nothing from this file, so the main suite and
 * its baselines are untouched.
 *
 * WEBKIT NOTE: Playwright's webkit fill() sets the DOM value without
 * the input event React's controlled components listen for — the
 * first post-hydration render rolls the field back to empty (probed:
 * fill reads 18 immediately, 0 within ~200ms; typing holds). The
 * keyboard path (pressSequentially) is the faithful user interaction
 * anyway, so every text entry in THIS spec types.
 */
import { expect, test } from "./fixtures";

const E2E_ENABLED = process.env.CQ_E2E === "1";
const BASE = process.env.CQ_E2E_BASE_URL ?? "https://localhost:3000";

test.skip(!E2E_ENABLED, "set CQ_E2E=1 (and the CQ_E2E_* env) to run this suite.");

/** Student login typed through the keyboard path (see the webkit note).
 * The session anchor waits for the authenticated shell's navigation chrome
 * instead of the retired sidebar landmark. */
async function studentLoginTyped(
  page: import("@playwright/test").Page,
  accountRaw: string,
): Promise<void> {
  const [username, password] = accountRaw.split(":");
  await page.goto(`${BASE}/login`);
  await page.getByRole("button", { name: "使用密码登录" }).click();
  await page.getByLabel("账号", { exact: true }).pressSequentially(username, { delay: 2 });
  await page.getByLabel("密码").pressSequentially(password, { delay: 2 });
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await expect(page.locator(".app-tabbar, .app-bottomnav").first()).toBeVisible({
    timeout: 15_000,
  });
}

test.describe("cross-browser smoke (firefox + webkit subset)", () => {
  test("login → task square renders cards → one task detail loads", async ({ page }) => {
    await studentLoginTyped(page, process.env.CQ_E2E_STUDENT ?? "");
    await page.goto(`${BASE}/tasks`);
    const firstCard = page.locator(".task-card").first();
    await expect(firstCard).toBeVisible({ timeout: 20_000 });
    await firstCard.getByRole("link").first().click();
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({
      timeout: 20_000,
    });
  });

  test("claim flow surface mounts (the client island)", async ({ page }) => {
    await studentLoginTyped(page, process.env.CQ_E2E_STUDENT ?? "");
    const taskUrl = process.env.CQ_E2E_TASK_URL;
    test.skip(
      taskUrl === undefined,
      "needs CQ_E2E_TASK_URL (the seeded open task deep link)",
    );
    await page.goto(`${BASE}${taskUrl}`);
    await expect(
      page.locator(".claim-panel, .task-detail-body section").first(),
    ).toBeVisible({ timeout: 20_000 });
  });

  test("staff surface renders behind its gate", async ({ browser }) => {
    const staff = (process.env.CQ_E2E_STAFF ?? "").split(":");
    test.skip(!staff[0], "needs CQ_E2E_STAFF (the seeded staff contract)");
    const page = await browser.newPage();
    await page.goto(`${BASE}/login`);
    await page.getByRole("button", { name: "使用密码登录" }).click();
    await page.getByLabel("账号", { exact: true }).pressSequentially(staff[0], { delay: 2 });
    await page.getByLabel("密码").pressSequentially(staff[1] ?? "", { delay: 2 });
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
    await page.goto(`${BASE}/teacher/reviews`);
    await expect(page.locator(".review-item, .section").first()).toBeVisible({
      timeout: 20_000,
    });
    await page.close();
  });
});
