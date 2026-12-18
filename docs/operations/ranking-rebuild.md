# 排行榜重建运维手册

对应规格：`docs/superpowers/specs/2026-09-19-campusquest-design.md` §17.3 / §45 第 29 项。

排行榜的 Redis Sorted Set 只是投影；PostgreSQL `points_ledger` 是事实源。以下情况由运维人工触发一次全量重建：

- Redis 数据丢失、被清空或切到新实例；
- 发现日 / 月 / 总榜与 PostgreSQL 聚合不一致（例如漏投投影任务）；
- 大规模冲销或数据修复后需要确认投影收敛。

## 触发命令

在具备 worker 同一套部署环境变量（至少 `DATABASE_URL`、`REDIS_URL`）的后端运行环境中执行：

```bash
cd backend
uv run celery -A app.workers.celery_app:celery_app call \
  workers.rebuild_all_rankings \
  --args='["manual-20261219-001"]'
```

- `request_id` 是运维自定关联串，会进入开始/结束日志；每次人工操作使用新值便于检索。
- 命令只读 PostgreSQL，删除并重写全部 `ranking:*` 键（包括清理已无成员的旧键），不会修改任何业务表或 Ledger。
- 任务幂等：重复执行得到相同的榜面；失败后可直接重跑，不需要手工清 Redis。
- 不设 Celery 自动重试：依赖不可用时任务失败并原样保留现有榜面，修复依赖后重新触发即可。

## 结果核对

任务返回 JSON 摘要：

- `keys_rebuilt`：重写的日 / 月 / 总榜键；
- `members_written`：写入成员总数；
- `stale_keys_deleted`：清理的过期键。

可再用只读接口抽查 `GET /api/v1/rankings/daily`、`/monthly`、`/all` 与成长页总积分是否一致。

## 范围说明

- V1 不提供 HTTP 管理入口，也不加入 Celery beat 周期；这是 §17.3 的已定运维形态。
- 自动投影任务与重建共享同一套聚合规则（`app.modules.rankings`），运维侧不要另写 SQL 手改 Redis。