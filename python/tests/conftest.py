from dataclasses import dataclass, field
from typing import Any

import pytest

from agent_tool_confirm import Countersign, HmacKey, MemorySpentTokenStore

SECRET = "c2lnbmF0dXJlLWtleS1mb3ItdGVzdHMtb25seS0wMDE"
OTHER_SECRET = "YW5vdGhlci1rZXktdGhhdC1tdXN0LW5vdC12ZXJpZnk"
DELETE_CALL: dict[str, Any] = {"name": "delete_customer", "arguments": {"customerId": "cus_42", "hard": True}}


@dataclass
class FakeClock:
    seconds: float = 1_767_225_600

    def now(self) -> float:
        return self.seconds

    def advance(self, seconds: float) -> None:
        self.seconds += seconds


@dataclass
class Rig:
    countersign: Countersign
    clock: FakeClock
    store: MemorySpentTokenStore = field(default_factory=MemorySpentTokenStore)


def make_rig(**overrides: Any) -> Rig:
    clock = FakeClock()
    store = overrides.pop("store", MemorySpentTokenStore())
    options: dict[str, Any] = {"signer": HmacKey(kid="k1", secret=SECRET), "store": store, "now": clock.now}
    options.update(overrides)
    return Rig(Countersign(**options), clock, store)


@pytest.fixture
def rig() -> Rig:
    return make_rig()
