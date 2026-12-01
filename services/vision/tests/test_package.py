import re
from pathlib import Path

import tabletop_vision

REPO_ROOT = Path(__file__).resolve().parents[3]


def test_version_is_set():
    assert re.fullmatch(r"\d+\.\d+\.\d+", tabletop_vision.__version__)


def test_protocol_version_matches_typescript():
    ts = (REPO_ROOT / "packages/protocol/src/index.ts").read_text(encoding="utf-8")
    match = re.search(r"export const PROTOCOL_VERSION = (\d+);", ts)
    assert match, "PROTOCOL_VERSION not found in packages/protocol/src/index.ts"
    assert int(match.group(1)) == tabletop_vision.PROTOCOL_VERSION
