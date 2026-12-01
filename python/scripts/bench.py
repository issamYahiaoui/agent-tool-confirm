"""Sign and verify time for the Python package. Writes bench/results/python.json.

Rules (STANDARDS 4.13): warm-up, >= 30 measured runs, monotonic clock, raw samples committed.
"""

import asyncio
import json
import math
import os
import platform
import subprocess
import time
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from agent_tool_confirm import Countersign, HmacKey, MemorySpentTokenStore, Signer
from agent_tool_confirm.ed25519 import Ed25519Signer

WARMUP = 2_000
RUNS = 1_000
CALL: dict[str, Any] = {
    "name": "payments.refund",
    "arguments": {
        "customerId": "cus_1001",
        "amountCents": 4999,
        "currency": "EUR",
        "reason": "duplicate charge",
    },
}
OUT = Path(__file__).parents[2] / "bench" / "results" / "python.json"


def _percentile(ordered: list[float], p: float) -> float:
    return ordered[min(len(ordered) - 1, math.ceil(p / 100 * len(ordered)) - 1)]


async def _measure(fn: Callable[[], Awaitable[object] | object]) -> dict[str, Any]:
    async def call() -> None:
        result = fn()
        if asyncio.iscoroutine(result):
            await result

    for _ in range(WARMUP):
        await call()
    samples: list[float] = []
    for _ in range(RUNS):
        start = time.perf_counter_ns()
        await call()
        samples.append((time.perf_counter_ns() - start) / 1_000)
    ordered = sorted(samples)
    return {
        "p50_us": round(_percentile(ordered, 50), 2),
        "p95_us": round(_percentile(ordered, 95), 2),
        "samples_us": [round(s, 2) for s in samples],
    }


def _cpu() -> str:
    try:
        for line in Path("/proc/cpuinfo").read_text().splitlines():
            if line.startswith("model name"):
                return line.split(":", 1)[1].strip()
    except OSError:
        pass
    return platform.processor() or "unknown CPU"


def _commit() -> str:
    try:
        return subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], text=True).strip()  # noqa: S607
    except (OSError, subprocess.CalledProcessError):
        return "unknown"


async def main() -> None:
    signers: list[tuple[str, Signer]] = [
        ("HS256", HmacKey(kid="bench", secret=bytes([9]) * 32)),
        ("EdDSA", Ed25519Signer(kid="bench", seed=bytes([9]) * 32)),
    ]
    results: dict[str, Any] = {}
    for alg, signer in signers:
        countersign = Countersign(signer=signer, store=MemorySpentTokenStore())
        token = countersign.preview(CALL).token

        async def round_trip(cs: Countersign = countersign) -> None:
            await cs.confirm(cs.preview(CALL).token)

        results[alg] = {
            "token_bytes": len(token.encode()),
            "sign": await _measure(lambda cs=countersign: cs.preview(CALL)),
            "verify": await _measure(lambda cs=countersign, t=token: cs.inspect(t)),
            "round_trip": await _measure(round_trip),
        }
    report = {
        "language": "Python",
        "runtime": f"CPython {platform.python_version()}",
        "machine": f"{_cpu()} ({os.cpu_count()} vCPU)",
        "commit": _commit(),
        "date": datetime.now(UTC).date().isoformat(),
        "warmup": WARMUP,
        "runs": RUNS,
        "call": CALL,
        "results": results,
    }
    OUT.write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {OUT.relative_to(OUT.parents[2])}")


if __name__ == "__main__":
    asyncio.run(main())
