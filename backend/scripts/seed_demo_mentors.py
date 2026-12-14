"""Seed the demo mentor directory into the running dev database.

Usage (from backend/, with the dev-stack environment exported):
  uv run python scripts/seed_demo_mentors.py

Idempotent: inserts a mentor only when no row with the same name exists.
The rows come from ``scripts/demo_mentors.json`` — the same fictional
content the frontend demo used before the domain existed.
"""

import asyncio
import json
import sys
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.modules.innovation.mentor_models import MentorProfile

DATA = Path(__file__).with_name("demo_mentors.json")


async def main() -> None:
    mentors = json.loads(DATA.read_text(encoding="utf-8"))
    engine = create_async_engine(get_settings().database_url)
    maker = async_sessionmaker(engine, expire_on_commit=False)
    now = datetime.now(UTC)
    created: list[str] = []
    async with maker() as session:
        for item in mentors:
            exists = await session.scalar(
                select(MentorProfile.id).where(MentorProfile.name == item["name"])
            )
            if exists is not None:
                continue
            session.add(
                MentorProfile(**item, is_published=True, created_at=now, updated_at=now)
            )
            created.append(item["name"])
        await session.commit()
    await engine.dispose()
    print(f"seeded {len(created)} mentors: {', '.join(created) or 'none (present)'}")


if __name__ == "__main__":
    asyncio.run(main())
