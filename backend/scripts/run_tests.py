"""Run the backend test suite and record the real result for the evaluation dashboard.

Usage (from the backend folder):
    python scripts/run_tests.py

It executes pytest as a subprocess, prints pytest's output, then writes
`data/test_results.json`. The dashboard reads that file through
`GET /api/evaluation/summary`, so the displayed test result is always a real run
of this suite — never a hard-coded claim. Exit code equals pytest's exit code.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
RESULTS_PATH = BACKEND_DIR / "data" / "test_results.json"
ANSI_RE = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")


def clean(text: str) -> str:
    return ANSI_RE.sub("", text).replace("\r\n", "\n").replace("\r", "\n")


def summarize(output: str, returncode: int) -> tuple[bool, str]:
    """Pull pytest's final summary line, e.g. '25 passed in 3.41s'."""
    lines = [line.strip() for line in clean(output).splitlines() if line.strip()]
    summary = ""
    for line in reversed(lines):
        if re.search(r"\b(passed|failed|error|errors|no tests ran)\b", line, re.IGNORECASE):
            summary = line.strip("= ").strip()
            break
    if not summary:
        summary = "pytest exited with code " + str(returncode)
    # A green run needs exit code 0 AND at least one passing test.
    passed = returncode == 0 and bool(re.search(r"\b\d+ passed\b", summary))
    return passed, summary


def main() -> int:
    command = [sys.executable, "-m", "pytest", "-q"]
    completed = subprocess.run(command, cwd=str(BACKEND_DIR), capture_output=True, text=True)
    output = clean((completed.stdout or "") + ("\n" + completed.stderr if completed.stderr else ""))
    print(output)
    passed, summary = summarize(output, completed.returncode)

    tail_lines = [line for line in output.splitlines() if line.strip()][-12:]
    payload = {
        "ran_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "passed": passed,
        "exit_code": int(completed.returncode),
        "summary": summary,
        "command": "python -m pytest -q",
        "output_tail": "\n".join(tail_lines)[-1800:],
    }
    RESULTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    RESULTS_PATH.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"Recorded test results to {RESULTS_PATH}: {summary}")
    return int(completed.returncode)


if __name__ == "__main__":
    raise SystemExit(main())
