/**
 * Task 3 (Plan 09): dashboard section views — the ready/empty derivations
 * per section (spec §42) and the fetch-stubbed wrappers that feed them
 * (wallet, rewards, monthly board). Pins the "nearest affordable reward"
 * presentation choice and the server-owned window/stock verdicts.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import {
  claimsSummaryView,
  nextActionView,
  pointsProgressView,
  rankSnapshotView,
  walletShelfView,
  withoutClaimedTasks,
} from "../features/dashboard/sections";
import { listRewards, myWallet, type RewardItemDto } from "../lib/api/points";
import { monthlyBoard } from "../lib/api/rankings";
import { listMyClaims } from "../lib/api/tasks";

type RecordedRequest = { url: string; method: string };

let recorded: RecordedRequest | undefined;
let responseFor: () => Response;
const originalFetch = globalThis.fetch;

function stubFetch(body: string, status = 200) {
  responseFor = () => new Response(body.length > 0 ? body : null, { status });
}

function reward(overrides: Partial<RewardItemDto>): RewardItemDto {
  return {
    id: "44444444-4444-4444-8444-444444444444",
    name: "文创帆布包",
    description: null,
    point_cost: 300,
    stock: 5,
    per_user_term_limit: null,
    available_from: null,
    available_until: null,
    window_open: true,
    ...overrides,
  };
}

const WALLET = {
  available_points: 160,
  earned_points: 500, // gross audit projection: a reversal already happened
  net_earned_points: 420,
  spendable_points: 160,
  point_debt: 0,
};

beforeEach(() => {
  recorded = undefined;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    recorded = {
      url: String(input),
      method: (init?.method ?? "GET").toUpperCase(),
    };
    return responseFor();
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("points + nearest-reward progress", () => {
  test("targets the cheapest item on the purchasable shelf", () => {
    const view = pointsProgressView(WALLET, [
      reward({ id: "a", name: "贵", point_cost: 500 }),
      reward({ id: "b", name: "便宜", point_cost: 300 }),
    ]);
    assert.equal(view.status, "ready");
    assert.equal(view.rewardName, "便宜");
    assert.equal(view.rewardCost, 300);
    assert.equal(view.remainingPoints, 140);
    assert.equal(view.ratio, 160 / 300);
  });

  test("already affordable -> no remaining distance", () => {
    const view = pointsProgressView(WALLET, [reward({ point_cost: 120 })]);
    assert.equal(view.remainingPoints, null);
    assert.equal(view.ratio, 1);
  });

  test("server verdicts respected: closed window and zero stock are not candidates", () => {
    const view = pointsProgressView(WALLET, [
      reward({ name: "窗口关闭", window_open: false, point_cost: 100 }),
      reward({ name: "无库存", stock: 0, point_cost: 150 }),
      reward({ name: "无限库存", stock: null, point_cost: 400 }),
    ]);
    // window/stock exclusions leave only the unbounded-stock item.
    assert.equal(view.rewardName, "无限库存");
  });

  test("empty shelf -> wallet numbers still shown with the empty shape", () => {
    const view = pointsProgressView(WALLET, []);
    assert.equal(view.status, "empty");
    assert.equal(view.rewardName, null);
    assert.equal(view.availablePoints, 160);
    assert.equal(view.netEarnedPoints, 420);
  });

  test("frozen points (available > spendable) surface as a note figure", () => {
    const view = pointsProgressView(
      { ...WALLET, spendable_points: 100 },
      [reward({ point_cost: 120 })],
    );
    assert.equal(view.frozenPoints, 60);
  });

  test("the overdraft rides as point_debt, verbatim — never a negative available", () => {
    const overdrawn = {
      ...WALLET,
      available_points: 0,
      spendable_points: 0,
      point_debt: 40,
    };
    const progress = pointsProgressView(overdrawn, [reward({ point_cost: 120 })]);
    assert.equal(progress.pointDebt, 40);
    assert.equal(progress.availablePoints, 0); // clamped server-side, shown as-is
    for (const status of ["loading", "error", "ready"] as const) {
      const view = walletShelfView(overdrawn, { status, items: [] });
      assert.equal(view.pointDebt, 40); // wallet fact on every branch
    }
  });

  test("wallet and rewards wrappers hit the exact endpoints", async () => {
    stubFetch(JSON.stringify(WALLET));
    const wallet = await myWallet();
    assert.equal(recorded?.url, "/api/v1/points/me");
    assert.equal(wallet.available_points, 160);

    stubFetch(JSON.stringify({ items: [reward({})] }));
    const rewards = await listRewards();
    assert.equal(recorded?.url, "/api/v1/rewards");
    assert.equal(rewards.items.length, 1);
  });
});

describe("wallet shelf gating (empty copy is a server verdict)", () => {
  test("loading shelf -> skeleton branch, no verdict and no empty copy", () => {
    const view = walletShelfView(WALLET, { status: "loading", items: [] });
    assert.deepEqual(view, { shelf: "loading", frozenPoints: 0, pointDebt: 0 });
  });

  test("failed shelf -> unavailable branch (wallet numbers stay, no empty copy)", () => {
    const view = walletShelfView(WALLET, { status: "error", items: [] });
    assert.deepEqual(view, { shelf: "unavailable", frozenPoints: 0, pointDebt: 0 });
  });

  test("frozen note rides every branch (wallet fact, not a shelf verdict)", () => {
    const frozen = { ...WALLET, spendable_points: 100 };
    for (const status of ["loading", "error"] as const) {
      const view = walletShelfView(frozen, { status, items: [] });
      assert.equal(view.frozenPoints, 60);
    }
  });

  test("ready shelf -> verdict with the progress view", () => {
    const view = walletShelfView(WALLET, {
      status: "ready",
      items: [reward({ point_cost: 120 })],
    });
    assert.equal(view.shelf, "verdict");
    assert.equal(view.progress.status, "ready");
    assert.equal(view.progress.rewardName, "文创帆布包");
  });

  test("ready but empty shelf -> verdict empty: the empty copy renders ONLY here", () => {
    const view = walletShelfView(WALLET, { status: "ready", items: [] });
    assert.equal(view.shelf, "verdict");
    assert.equal(view.progress.status, "empty");
    assert.equal(view.progress.rewardName, null);
  });
});

describe("claims summary grouping", () => {
  const claim = (status: string) => ({
    claim_id: `${status}-claim`,
    task_id: "11111111-1111-4111-8111-111111111111",
    task_title: "图书馆书影采集",
    status,
    platform: "小红书",
    keyword: "图书馆",
    claimed_at: "2026-09-20T08:00:00Z",
    deadline_at: "2026-09-20T20:00:00Z",
    grace_deadline_at: "2026-09-21T20:00:00Z",
    base_reward_points_snapshot: 200,
    // QA #15/#12 amendments + UX sweep claim projection on MyClaimDto.
    latest_submission_id: null,
    allowed_file_types: ["CSV"],
    revision_deadline_at: null,
    reward_lock_status: "NONE",
    reward_tier_locked: null,
    locked_reward_points: null,
    terminal_at: null,
  });

  test("active and revision claims split; terminal history drops out", () => {
    const view = claimsSummaryView([
      claim("CLAIMED"),
      claim("REVISION_REQUIRED"),
      claim("COMPLETED"),
      claim("ABANDONED"),
      claim("UNDER_REVIEW"),
    ]);
    assert.deepEqual(
      view.active.map((row) => row.status),
      ["CLAIMED", "UNDER_REVIEW"],
    );
    assert.deepEqual(
      view.revision.map((row) => row.status),
      ["REVISION_REQUIRED"],
    );
  });

  test("empty own-claims page -> both groups empty (empty state renders)", () => {
    const view = claimsSummaryView([]);
    assert.deepEqual(view, { active: [], revision: [] });
  });

  test("own-claims wrapper rides the dashboard page size", async () => {
    stubFetch(JSON.stringify({ items: [], total: 0, limit: 10, offset: 0 }));
    await listMyClaims({ limit: 10 });
    assert.equal(recorded?.url, "/api/v1/me/claims?limit=10");
  });
});

describe("monthly rank snapshot", () => {
  const board = (myRank: number | null, myScore: number | null) =>
    JSON.stringify({
      entries: [
        { nickname: "同学甲", display_honor: "月度之星", score: 900, rank: 1 },
        { nickname: "同学乙", display_honor: null, score: 850, rank: 2 },
        { nickname: "同学丙", display_honor: null, score: 800, rank: 3 },
        { nickname: "同学丁", display_honor: null, score: 700, rank: 4 },
      ],
      my_rank: myRank,
      my_score: myScore,
    });

  test("ready: own standing + a 3-row top-of-board slice", () => {
    const view = rankSnapshotView(JSON.parse(board(7, 640)));
    assert.equal(view.status, "ready");
    assert.equal(view.rank, 7);
    assert.equal(view.score, 640);
    assert.equal(view.top.length, 3);
    assert.equal(view.top[0].displayHonor, "月度之星");
  });

  test("server says no score -> empty snapshot (empty state renders)", () => {
    const view = rankSnapshotView(JSON.parse(board(null, null)));
    assert.equal(view.status, "empty");
    assert.deepEqual(view.top, []);
  });

  test("board wrapper reads the monthly endpoint with a board size", async () => {
    stubFetch(board(1, 900));
    await monthlyBoard(5);
    assert.equal(recorded?.url, "/api/v1/rankings/monthly?limit=5");
  });
});

describe("nextActionView (the hero's 当前最重要; brief §9)", () => {
  const claim = (
    status: string,
    deadline: string,
    id: string,
    revisionDeadline: string | null = null,
  ) => ({
    claim_id: id,
    task_id: `${id}-task`,
    task_title: `任务${id}`,
    status,
    platform: "小红书",
    keyword: "图书馆",
    claimed_at: "2026-09-20T08:00:00Z",
    deadline_at: deadline,
    grace_deadline_at: deadline,
    base_reward_points_snapshot: 200,
    latest_submission_id: null,
    allowed_file_types: ["CSV"],
    revision_deadline_at: revisionDeadline,
    reward_lock_status: "NONE",
    reward_tier_locked: null,
    locked_reward_points: null,
    terminal_at: null,
  });

  test("a teacher-returned revision outranks everything (someone waits on you)", () => {
    const view = nextActionView([
      claim("CLAIMED", "2026-09-20T18:00:00Z", "a"),
      claim("REVISION_REQUIRED", "2026-09-21T18:00:00Z", "b", "2026-09-24T18:00:00Z"),
    ]);
    assert.equal(view?.kind, "revision");
    assert.equal(view?.claimId, "b");
    // The active deadline stays null for a revision; the revision's own
    // deadline (when served) rides its dedicated field.
    assert.equal(view?.deadlineAt, null);
    assert.equal(view?.revisionDeadlineAt, "2026-09-24T18:00:00Z");
  });

  test("otherwise the EARLIEST ISO deadline among active claims wins", () => {
    const view = nextActionView([
      claim("CLAIMED", "2026-09-22T00:00:00Z", "late"),
      claim("CLAIMED", "2026-09-20T20:00:00Z", "early"),
    ]);
    assert.equal(view?.kind, "active");
    assert.equal(view?.claimId, "early");
    assert.equal(view?.deadlineAt, "2026-09-20T20:00:00Z");
  });

  test("no open work -> null (terminal claims only)", () => {
    assert.equal(nextActionView([claim("COMPLETED", "2026-09-20T20:00:00Z", "done")]), null);
    assert.equal(nextActionView([]), null);
  });
});

describe("withoutClaimedTasks (dashboard discovery dedup)", () => {
  const claim = (status: string, taskId: string) => ({
    claim_id: `${status}-${taskId}`,
    task_id: taskId,
    task_title: "t",
    status,
    platform: "p",
    keyword: "k",
    claimed_at: "2026-09-20T08:00:00Z",
    deadline_at: "2026-09-21T08:00:00Z",
    grace_deadline_at: "2026-09-21T08:00:00Z",
    base_reward_points_snapshot: 1,
    latest_submission_id: null,
    allowed_file_types: ["CSV"],
    revision_deadline_at: null,
    reward_lock_status: "NONE",
    reward_tier_locked: null,
    locked_reward_points: null,
    terminal_at: null,
  });

  test("cards behind an OPEN or REVISION claim hide; terminal claims do not hide", () => {
    const cards = [
      { id: "t1", title: "A" },
      { id: "t2", title: "B" },
      { id: "t3", title: "C" },
    ];
    const kept = withoutClaimedTasks(cards, [
      claim("CLAIMED", "t1"),
      claim("REVISION_REQUIRED", "t2"),
      claim("COMPLETED", "t3"),
    ]);
    assert.deepEqual(
      kept.map((card) => card.id),
      ["t3"],
    );
  });

  test("no claims -> the cards pass through untouched", () => {
    const cards = [{ id: "t1" }, { id: "t2" }];
    assert.deepEqual(withoutClaimedTasks(cards, []), cards);
  });
});
