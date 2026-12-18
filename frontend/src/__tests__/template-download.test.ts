/**
 * Submission-template download pins (owner request 2026-10-16; TDD with
 * mutation checks): the Content-Disposition filename extraction and the
 * request shape (bearer + cookie + the mount prefix + the Accept
 * header). The endpoint is backend-pending; the pins hold the frozen
 * contract.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  clearAccessToken,
  resetAccessTokenManagerForTests,
  setAccessToken,
} from "../lib/accessToken";
import {
  downloadSubmissionTemplate,
  templateFilenameFromDisposition,
} from "../features/submissions/templateDownload";

type Recorded = {
  url: string;
  headers: Record<string, string>;
  credentials: RequestCredentials | undefined;
};

const originalFetch = globalThis.fetch;
let recorded: Recorded | undefined;
let responseFor: () => Response;

function stubFetch(body: string, status = 200, headers: Record<string, string> = {}) {
  responseFor = () => new Response(body.length > 0 ? body : null, { status, headers });
}

describe("templateFilenameFromDisposition", () => {
  test("plain and quoted filename= forms", () => {
    assert.equal(
      templateFilenameFromDisposition('attachment; filename="t.csv"', "f.csv"),
      "t.csv",
    );
    assert.equal(
      templateFilenameFromDisposition("attachment; filename=t-1.csv", "f.csv"),
      "t-1.csv",
    );
  });

  test("UTF-8'' encoded form decodes; null/broken fall back", () => {
    assert.equal(
      templateFilenameFromDisposition(
        "attachment; filename*=UTF-8''%E6%A8%A1%E6%9D%BF.csv",
        "f.csv",
      ),
      "模板.csv",
    );
    assert.equal(templateFilenameFromDisposition(null, "f.csv"), "f.csv");
    assert.equal(
      templateFilenameFromDisposition("inline", "f.csv"),
      "f.csv",
    );
  });
});

describe("downloadSubmissionTemplate (the frozen request contract)", () => {
  test("GETs the mount-prefixed task path with bearer, cookies, and Accept: text/csv", async () => {
    stubFetch("﻿platform,keyword", 200, {
      "Content-Disposition": 'attachment; filename="tpl.csv"',
      "Content-Type": "text/csv; charset=utf-8",
    });
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers: Record<string, string> = {};
      new Headers(init?.headers).forEach((value, key) => {
        headers[key] = value;
      });
      recorded = {
        url: String(input),
        headers,
        credentials: init?.credentials,
      };
      return responseFor();
    }) as typeof fetch;
    try {
      setAccessToken("bearer-for-test");
      const download = await downloadSubmissionTemplate("task/uuid-1");
      assert.equal(recorded?.url, "/api/v1/tasks/task%2Fuuid-1/submission-template");
      assert.equal(recorded?.credentials, "include");
      assert.equal(recorded?.headers.accept, "text/csv");
      assert.match(recorded?.headers.authorization ?? "", /^Bearer /);
      assert.equal(download.filename, "tpl.csv");
      assert.equal(await download.blob.text(), "platform,keyword");
    } finally {
      clearAccessToken();
      globalThis.fetch = originalFetch;
    }
  });

  test("a non-2xx JSON envelope keeps its typed code and request id", async () => {
    stubFetch(
      JSON.stringify({
        error: {
          code: "NOT_FOUND",
          message: "模板不存在",
          details: null,
          request_id: "req-template-1",
        },
      }),
      404,
      { "Content-Type": "application/json", "X-Request-ID": "req-template-1" },
    );
    globalThis.fetch = (async () => responseFor()) as typeof fetch;
    try {
      await assert.rejects(
        downloadSubmissionTemplate("t1"),
        (error: unknown) => {
          assert.equal((error as { status?: number }).status, 404);
          assert.equal((error as { code?: string }).code, "NOT_FOUND");
          assert.equal(
            (error as { requestId?: string }).requestId,
            "req-template-1",
          );
          return true;
        },
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("an expired bearer rotates once through the shared transport and retries", async () => {
    const calls: Array<{ url: string; authorization: string | null }> = [];
    resetAccessTokenManagerForTests();
    let templateCalls = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const authorization = new Headers(init?.headers).get("Authorization");
      calls.push({ url, authorization });
      if (url === "/api/v1/tasks/t1/submission-template") {
        templateCalls += 1;
        if (templateCalls === 1) {
          return new Response(
            JSON.stringify({
              error: {
                code: "AUTHENTICATION_REQUIRED",
                message: "未登录或登录状态已失效",
                details: null,
                request_id: null,
              },
            }),
            {
              status: 401,
              headers: { "Content-Type": "application/json" },
            },
          );
        }
        return new Response("platform,keyword", {
          status: 200,
          headers: {
            "Content-Disposition": 'attachment; filename="tpl.csv"',
            "Content-Type": "text/csv; charset=utf-8",
          },
        });
      }
      if (url === "/api/v1/auth/refresh") {
        return new Response(
          JSON.stringify({
            access_token: "rotated-token",
            csrf_token: "ct",
            token_type: "bearer",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`unexpected fetch: ${url}`);
    }) as typeof fetch;
    try {
      setAccessToken("stale-token");
      const download = await downloadSubmissionTemplate("t1");
      assert.equal(download.filename, "tpl.csv");
      assert.equal(await download.blob.text(), "platform,keyword");
      assert.deepEqual(
        calls.map((call) => call.url),
        [
          "/api/v1/tasks/t1/submission-template",
          "/api/v1/auth/refresh",
          "/api/v1/tasks/t1/submission-template",
        ],
      );
      assert.equal(calls[0]?.authorization, "Bearer stale-token");
      assert.equal(calls[1]?.authorization, null);
      assert.equal(calls[2]?.authorization, "Bearer rotated-token");
    } finally {
      clearAccessToken();
      resetAccessTokenManagerForTests();
      globalThis.fetch = originalFetch;
    }
  });
});
