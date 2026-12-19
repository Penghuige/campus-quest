/**
 * UX sweep copy pins:
 * - one return-to-login link across the forgot-password flow;
 * - registration no longer tells new students they await admin approval
 *   (accounts activate immediately; the legacy pending banner stays);
 * - staff invitation copy no longer claims TOTP 2FA is required;
 * - welcome/overview keep honest entry labels and a visible login/register
 *   path plus a preview disclosure.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

describe("auth copy and flow consistency", () => {
  test("forgot-password renders exactly one 返回登录 link", () => {
    const page = read("src/app/(auth)/forgot-password/page.tsx");
    const form = read("src/features/auth/PasswordResetForm.tsx");
    const occurrences = `${page}\n${form}`.match(/返回登录/g) ?? [];
    assert.equal(occurrences.length, 1);
  });

  test("registration copy no longer mentions pending admin review", () => {
    const page = read("src/app/(auth)/register/page.tsx");
    const form = read("src/features/auth/RegisterForm.tsx");
    const login = read("src/features/auth/UnifiedLoginPanel.tsx");
    assert.doesNotMatch(page, /待管理员审核|需管理员审核|审核期间/);
    assert.doesNotMatch(form, /待管理员审核|需管理员审核|审核期间/);
    assert.doesNotMatch(login, /账号需管理员审核|审核前可浏览/);
  });

  test("the legacy PENDING_APPROVAL banner stays honest", () => {
    const banner = read("src/features/auth/ApprovalPendingBanner.tsx");
    assert.match(banner, /账号待管理员审核。/);
  });

  test("staff invitation copy mentions no TOTP obligation", () => {
    const page = read("src/app/(auth)/staff/invite/[token]/page.tsx");
    assert.doesNotMatch(page, /TOTP|动态口令|绑定/);
    assert.match(page, /管理员需设置密码/);
  });
});

describe("welcome and overview entry honesty", () => {
  test("welcome has clear Chinese entry labels and no English cursor hint", () => {
    const stage = read("src/features/welcome/WelcomeStage.tsx");
    const seal = read("src/features/welcome/SealScene.tsx");
    assert.doesNotMatch(stage, /Move your cursor/);
    assert.doesNotMatch(stage, />\s*直接进入\s*</);
    assert.match(stage, /预览平台/);
    assert.match(stage, /登录 \/ 注册/);
    assert.match(stage, /直接进入登录/);
    assert.match(stage, /移动光标/);
    assert.match(seal, /向下滚动/);
    assert.doesNotMatch(seal, />SCROLL</);
  });

  test("overview discloses preview status and offers login/register CTAs", () => {
    const stage = read("src/features/overview/OverviewStage.tsx");
    const page = read("src/app/overview/page.tsx");
    assert.match(stage, /功能预览/);
    assert.match(stage, /以下为界面示意/);
    assert.match(stage, /登录平台/);
    assert.match(stage, /注册学生账号/);
    assert.match(stage, /关闭菜单/);
    assert.doesNotMatch(stage, /Close Menu/);
    assert.match(page, /功能预览/);
  });
});

describe("unified theme wiring", () => {
  test("unified-theme.css is imported last by globals.css", () => {
    const globals = read("src/app/globals.css");
    const imports = [...globals.matchAll(/@import\s+"\.\/styles\/([^"]+)";/g)].map(
      (match) => match[1],
    );
    assert.equal(imports[imports.length - 1], "unified-theme.css");
  });
});