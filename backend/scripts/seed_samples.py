"""CLI script to idempotently preload bundled EN+RU sample documents into SQLite."""

import json
from pathlib import Path
import sys

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.db.database import SessionLocal, init_db  # noqa: E402
from app.services.seed_service import seed_sample_documents  # noqa: E402


def main() -> None:
    init_db()
    with SessionLocal() as db:
        summary = seed_sample_documents(db, with_starter_cards=True)
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
