"use client";
/**
 * The admin dashboard island (V1.1 spec §4.1, Wave 2a): ONE aggregate
 * request (`GET /admin/overview`) rendered as the workspace's landing
 * — the census cards (users by role/status), the task-lifecycle
 * distribution, the two pending queues, and today's operational pulse.
 *
 * All numbers are backend-owned (the fixed-key contract: by_role/
 * by_status carry every key, zero values included — the UI renders the
 * full machine, never a data-dependent subset); loading/error ride the
 * shared Section states, and a manual refresh re-fires the one call.
 */
import { useCallback, useEffect, useState } from "react";

import { SectionError, SectionSkeleton } from "@/components/ui/sectionStates";
import { Button } from "@/components/ui/button";

import { roleLabel, userStatusView } from "@/lib/userLabels";
import { taskStatusView } from "./teacherView";
import {
  fetchAdminOverview,
  fetchInnovationOverview,
  type AdminOverviewDto,
  type InnovationOverviewDto,
} from "./adminPowersApi";

type Phase = "loading" | "ready" | "error";

/* Accessible, non-alarm palette drawn from shared tokens: blue, green,
 * violet and amber — no category (e.g. 导师) uses a danger/alarm red. */
const CATALOGUE_ITEMS = [
  { key: "projects", label: "项目", color: "var(--primary)" },
  { key: "mentors", label: "导师", color: "var(--success)" },
  { key: "talents", label: "人才", color: "var(--rarity-epic)" },
  { key: "achievements", label: "校内成果", color: "var(--warning)" },
] as const;

type CatalogueKey = (typeof CATALOGUE_ITEMS)[number]["key"];

const DONUT_RADIUS = 56;
const DONUT_STROKE = 16;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;
/** Visible air between slices; the round caps eat half a stroke each side. */
const DONUT_GAP = 6;
const DONUT_LIFT = 7;

/**
 * The catalogue ring (owner 2026-12-11): four independent totals as a
 * colourful donut. The legend doubles as the control surface — picking a
 * row lifts that slice out of the ring and swaps the centre readout to
 * its own count; the ring is aria-hidden because every number it encodes
 * is spelled out in the legend below.
 */
function CatalogueDonut({ data }: { data: InnovationOverviewDto }) {
  const [activeKey, setActiveKey] = useState<CatalogueKey | null>(null);
  const items = [...CATALOGUE_ITEMS].sort((a, b) => data[b.key] - data[a.key]);
  const total = items.reduce((sum, item) => sum + data[item.key], 0);

  let cursor = 0;
  const segments = items.map((item) => {
    const value = data[item.key];
    const length = total > 0 ? (value / total) * DONUT_CIRCUMFERENCE : 0;
    const start = cursor;
    cursor += length;
    // Leave a readable gap between slices (a segment smaller than the gap
    // keeps its full length so tiny values stay visible).
    const dash =
      length > DONUT_STROKE + DONUT_GAP + 1
        ? length - (DONUT_STROKE + DONUT_GAP)
        : Math.max(length, 0.8);
    // The lift is applied inside the rotated ring group, so the angle is
    // the slice's own mid-angle measured along the ring path.
    const midAngle = ((start + length / 2) / DONUT_CIRCUMFERENCE) * 2 * Math.PI;
    return {
      ...item,
      value,
      dash,
      offset: -start,
      liftX: Math.cos(midAngle) * DONUT_LIFT,
      liftY: Math.sin(midAngle) * DONUT_LIFT,
    };
  });

  const active = items.find((item) => item.key === activeKey) ?? null;

  return (
    <div className="catalogue-chart">
      <div className="catalogue-donut">
        <svg viewBox="0 0 160 160" aria-hidden="true" focusable="false">
          <g transform="rotate(-90 80 80)">
            {total === 0 ? (
              <circle
                cx="80"
                cy="80"
                r={DONUT_RADIUS}
                fill="none"
                stroke="var(--surface-2)"
                strokeWidth={DONUT_STROKE}
              />
            ) : (
              segments
                .filter((segment) => segment.value > 0)
                .map((segment) => (
                  <g
                    key={segment.key}
                    className="catalogue-donut-seg"
                    style={{
                      transform:
                        activeKey === segment.key
                          ? `translate(${segment.liftX}px, ${segment.liftY}px)`
                          : undefined,
                    }}
                  >
                    <circle
                      cx="80"
                      cy="80"
                      r={DONUT_RADIUS}
                      fill="none"
                      stroke={segment.color}
                      strokeWidth={
                        activeKey === segment.key
                          ? DONUT_STROKE + 3
                          : DONUT_STROKE
                      }
                      strokeLinecap="round"
                      strokeDasharray={`${segment.dash} ${DONUT_CIRCUMFERENCE - segment.dash}`}
                      strokeDashoffset={segment.offset}
                      opacity={
                        activeKey !== null && activeKey !== segment.key
                          ? 0.35
                          : 1
                      }
                    />
                  </g>
                ))
            )}
          </g>
        </svg>
        <div className="catalogue-donut-center">
          <span className="catalogue-donut-value">
            {active ? data[active.key] : total}
          </span>
          <span className="catalogue-donut-caption">
            {active ? active.label : "合计"}
          </span>
        </div>
      </div>
      <ul className="catalogue-legend" aria-label="目录数量对比">
        {items.map((item) => (
          <li key={item.key}>
            <button
              type="button"
              className="catalogue-legend-item"
              aria-pressed={activeKey === item.key}
              onClick={() =>
                setActiveKey((current) =>
                  current === item.key ? null : item.key,
                )
              }
            >
              <span
                className="catalogue-legend-dot"
                style={{ background: item.color }}
                aria-hidden="true"
              />
              <span className="catalogue-legend-label">{item.label}</span>
              <span className="catalogue-legend-value">{data[item.key]}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="metric">
      <span className="metric-label">{label}</span>
      <span className="metric-value">{value}</span>
    </div>
  );
}

/** A two-column label/value strip (the task-facts idiom). */
function FactLine({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="fact-row">
      <dt className="fact-label">{label}</dt>
      <dd className="fact-value">{value}</dd>
    </div>
  );
}

export function AdminDashboard() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [data, setData] = useState<AdminOverviewDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [cataloguePhase, setCataloguePhase] = useState<Phase>("loading");
  const [catalogue, setCatalogue] = useState<InnovationOverviewDto | null>(null);
  const [catalogueError, setCatalogueError] = useState<unknown>(null);

  const load = useCallback(() => {
    setPhase("loading");
    setError(null);
    setCataloguePhase("loading");
    setCatalogueError(null);
  }, []);

  useEffect(() => {
    if (phase !== "loading") {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const overview = await fetchAdminOverview();
        if (!cancelled) {
          setData(overview);
          setPhase("ready");
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause);
          setPhase("error");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [phase]);

  useEffect(() => {
    if (cataloguePhase !== "loading") {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const overview = await fetchInnovationOverview();
        if (!cancelled) {
          setCatalogue(overview);
          setCataloguePhase("ready");
        }
      } catch (cause) {
        if (!cancelled) {
          setCatalogueError(cause);
          setCataloguePhase("error");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cataloguePhase]);

  return (
    <>
      <section className="section" aria-label="管理台概览">
        <div className="section-head">
          <h2 className="section-title">今日运营</h2>
          <Button variant="ghost" onClick={load} disabled={phase === "loading"}>
            刷新
          </Button>
        </div>
        {phase === "loading" ? (
          <SectionSkeleton lines={4} />
        ) : phase === "error" ? (
          <SectionError
            error={error}
            onRetry={load}
            retryLabel="重新加载概览"
          />
        ) : data === null ? null : (
          <>
            <div className="metric-row">
              <Metric label="今日新增用户" value={data.today.new_users} />
              <Metric label="今日活跃用户" value={data.today.active_users} />
              <Metric
                label="待审提交"
                value={data.pending_submissions}
              />
              <Metric
                label="待审兑换"
                value={data.pending_redemptions}
              />
            </div>

            <h3 className="section-title">用户</h3>
            <div className="metric-row">
              <Metric label="用户总数" value={data.users.total} />
              {Object.entries(data.users.by_role).map(([role, count]) => (
                <Metric key={role} label={roleLabel(role)} value={count} />
              ))}
            </div>
            <dl className="fact-rows">
              {Object.entries(data.users.by_status).map(([status, count]) => (
                <FactLine
                  key={status}
                  label={userStatusView(status).label}
                  value={count}
                />
              ))}
            </dl>

            <h3 className="section-title">任务状态分布</h3>
            <dl className="fact-rows">
              {Object.entries(data.tasks.by_status).map(([status, count]) => (
                <FactLine
                  key={status}
                  label={taskStatusView(status).label}
                  value={count}
                />
              ))}
            </dl>
          </>
        )}
      </section>

      <section className="section" aria-label="双创目录统计">
        <div className="section-head">
          <h3 className="section-title">双创目录统计</h3>
          <Button
            variant="ghost"
            onClick={() => setCataloguePhase("loading")}
            disabled={cataloguePhase === "loading"}
          >
            刷新
          </Button>
        </div>
        <p className="field-hint">
          项目、导师、人才与校内成果的目录数量对比（与上方用户/任务运营统计分开统计）。
        </p>
        {cataloguePhase === "loading" ? (
          <SectionSkeleton lines={2} />
        ) : cataloguePhase === "error" ? (
          <SectionError
            error={catalogueError}
            onRetry={() => setCataloguePhase("loading")}
            retryLabel="重新加载目录统计"
          />
        ) : catalogue === null ? null : (
          <CatalogueDonut data={catalogue} />
        )}
      </section>
    </>
  );
}
