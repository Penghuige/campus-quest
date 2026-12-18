/**
 * Student mobile-code registration wrapper (auth-extension-II spec §5) —
 * the inline login-page register leg. The mobile-code LOGIN family
 * (request/verify) and the remembered-device pair retired with the
 * unified-login batch: the login surfaces ride the challenge family in
 * api.ts (spec §3), and the register leg keeps ITS frozen path and
 * envelope (§3.3: not in the retirement list).
 */
import { apiRequest } from "@/lib/api";

import { adoptFullLogin } from "./api";
import type { components } from "@/lib/api/schema";

type Schemas = components["schemas"];

/**
 * The inline register leg (POST /auth/mobile-code/register — §3.3:
 * untouched): the unregistered arm's register_token (now handed by
 * /auth/challenge/verify) + the student number (and the register
 * page's OPTIONAL-password semantics — null when unset; nickname
 * rides the backend's student-number default) complete the account
 * AND the login. The 201 body is the ④ envelope `{user, tokens}` —
 * the tokens adopt the shared dance and the caller lands on the
 * student home (approval disabled 2026-12-18: the account is ACTIVE).
 */
export async function registerViaMobileCode(
  registerToken: string,
  studentNumber: string,
  password: string | null,
): Promise<{ kind: "tokens"; tokens: Schemas["TokenPairResponse"] }> {
  const body = (await apiRequest<{ user?: unknown; tokens?: Schemas["TokenPairResponse"] }>(
    "/api/v1/auth/mobile-code/register",
    {
      method: "POST",
      body: {
        register_token: registerToken,
        student_number: studentNumber,
        password,
      },
    },
  )) as { user?: unknown; tokens?: Schemas["TokenPairResponse"] };
  if (typeof body !== "object" || body === null || body.tokens === undefined) {
    throw new Error("mobile-code register: the 201 body is not the {user, tokens} envelope");
  }
  adoptFullLogin(body.tokens);
  return { kind: "tokens", tokens: body.tokens };
}
