/**
 * Student points/rewards wrappers: wallet, shelf, redemption history and
 * the redeem POST contract.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import {
  listMyRedemptions,
  listRewards,
  myWallet,
  redeemReward,
} from "../lib/api/points";

type RecordedRequest = { url: string; method: string; body: string | null; headers: HeadersInit | undefined };

let recorded: RecordedRequest | undefined;
let responseFor: () => Response;
const originalFetch = globalThis.fetch;

function stubFetch(body: string, status = 200) {
  responseFor = () => new Response(body.length > 0 ? body : null, { status });
}

beforeEach(() => {
  recorded = undefined;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    recorded = {
      url: String(input),
      method: (init?.method ?? "GET").toUpperCase(),
      body: typeof init?.body === "string" ? init.body : null,
      headers: init?.headers,
    };
    return responseFor();
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("student points wrappers", () => {
  test("wallet and shelf hit their student endpoints", async () => {
    stubFetch(JSON.stringify({ available_points: 10, earned_points: 30, net_earned_points: 30, spendable_points: 10, point_debt: 0 }));
    await myWallet();
    assert.equal(recorded?.url, "/api/v1/points/me");

    stubFetch(JSON.stringify({ items: [] }));
    await listRewards();
    assert.equal(recorded?.url, "/api/v1/rewards");
  });

  test("redemption history forwards pagination and decodes own rows", async () => {
    stubFetch(
      JSON.stringify({
        items: [
          {
            id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            reward_item_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            item_name: "食堂奶茶券",
            status: "REQUESTED",
            points: 30,
            term_key: "2026-fall",
            created_at: "2026-09-21T08:00:00Z",
            decided_at: null,
            fulfilled_at: null,
          },
        ],
        total: 1,
        limit: 20,
        offset: 0,
      }),
    );
    const page = await listMyRedemptions({ limit: 20, offset: 0 });
    assert.equal(recorded?.url, "/api/v1/me/redemptions?limit=20&offset=0");
    assert.equal(page.items[0].item_name, "食堂奶茶券");
  });

  test("redeem posts with an advisory Idempotency-Key", async () => {
    stubFetch(JSON.stringify({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }), 201);
    await redeemReward("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "idem-key");
    assert.equal(recorded?.method, "POST");
    assert.equal(
      recorded?.url,
      "/api/v1/rewards/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/redeem",
    );
    const headers = new Headers(recorded?.headers);
    assert.equal(headers.get("Idempotency-Key"), "idem-key");
  });
});
