"""The API reference generator: public members only, base classes as users import them."""

import importlib.util
import sys
from pathlib import Path
from types import ModuleType

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "api_reference.py"


def load_script() -> ModuleType:
    spec = importlib.util.spec_from_file_location("api_reference", SCRIPT)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["api_reference"] = module
    spec.loader.exec_module(module)
    return module


def test_the_main_module_lists_every_export_with_signatures() -> None:
    markdown: str = load_script().module_markdown("agent_tool_confirm", "v9.9.9")
    import agent_tool_confirm

    for name in agent_tool_confirm.__all__:
        assert f"\n### {name}\n" in markdown, name
    assert "class Countersign(CountersignCore)" in markdown
    assert "async def confirm(" in markdown
    assert markdown.index("## Constants") < markdown.index("## Functions") < markdown.index("## Classes")
    assert "/blob/v9.9.9/python/src/agent_tool_confirm/application/countersign.py#L" in markdown


def test_private_names_and_typing_constructors_are_left_out() -> None:
    markdown: str = load_script().module_markdown("agent_tool_confirm", "main")
    assert "._" not in markdown.replace("__init__", "")
    assert "#### Signer.__init__" not in markdown
    assert "#### KeyRing.__init__" in markdown


def test_every_listed_module_is_written(tmp_path: Path) -> None:
    script = load_script()
    sys.argv = ["api_reference.py", str(tmp_path), "main"]
    script.main()
    written = sorted(path.stem for path in tmp_path.glob("*.md"))
    assert written == sorted(script.MODULES)
