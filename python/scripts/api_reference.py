"""Writes the Python API reference as Markdown, one file per public module.

pdoc reads the modules: signatures, annotations, defaults, and docstrings, attribute docstrings
included. This script only lays that out as Markdown, so the site renders the reference with the
same blocks and type as its other pages. Members follow pdoc's default rules: a module's
`__all__`, no private names, and constructors only when they take arguments.

    uv run python scripts/api_reference.py <out dir> [git ref for source links]
"""

import sys
from pathlib import Path
from typing import Any, cast

from pdoc import doc

REPO = "https://github.com/issamYahiaoui/agent-tool-confirm"
ROOT = Path(__file__).resolve().parents[2]

# The import paths a user writes; each needs its extra installed (`uv sync --all-extras`).
MODULES = [
    "agent_tool_confirm",
    "agent_tool_confirm.ed25519",
    "agent_tool_confirm.sql",
    "agent_tool_confirm.redis",
    "agent_tool_confirm.fastapi",
    "agent_tool_confirm.mcp",
]

# pdoc's own annotations leave a member's type parameter open.
type AnyDoc = doc.Doc[Any]


def members_of(namespace: doc.Module | doc.Class, *, own: bool) -> list[AnyDoc]:
    """A namespace's own members (a class) or all its members (a module, `__all__` applied)."""
    members = namespace.own_members if own else list(namespace.members.values())  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType, reportUnknownVariableType]
    return cast(list[AnyDoc], members)


def is_public(member: AnyDoc, exported: list[str] | None) -> bool:
    """pdoc's default template rules, minus the switches this project never sets."""
    if member.name == "__init__":
        # A protocol's `__init__` comes from `typing`, not from this package: nothing to show.
        return (
            isinstance(member, doc.Function)
            and bool(member.docstring or member.signature_without_self.parameters)
            and member.source_file is not None
            and member.source_file.is_relative_to(ROOT)
        )
    if member.name.startswith("_"):
        return False
    return exported is None or member.name in exported


def source_link(member: AnyDoc, ref: str) -> str:
    path, lines = member.source_file, member.source_lines
    if path is None or lines is None or not path.is_relative_to(ROOT):
        return ""
    return f"[Source]({REPO}/blob/{ref}/{path.relative_to(ROOT).as_posix()}#L{lines[0]}-L{lines[1]})\n\n"


def fence(code: str) -> str:
    return f"```python\n{code}\n```\n\n"


def docstring(member: AnyDoc) -> str:
    return f"{member.docstring.strip()}\n\n" if member.docstring.strip() else ""


def heading(member: AnyDoc, owner: str) -> str:
    """Module members are level 3 under their group; a class's own members are level 4."""
    return f"{'####' if owner else '###'} {owner}{member.name}\n\n"


def variable(member: doc.Variable, owner: str) -> str:
    default = f" = {member.default_value_str}" if member.default_value_str else ""
    code = fence(f"{member.name}{member.annotation_str}{default}")
    return heading(member, owner) + code + docstring(member)


def function(member: doc.Function, owner: str, ref: str) -> str:
    signature = str(member.signature_without_self if owner else member.signature)
    code = fence(f"{member.funcdef} {member.name}{signature}")
    return heading(member, owner) + code + docstring(member) + source_link(member, ref)


def class_(member: doc.Class, ref: str) -> str:
    # A base from this package shows as users import it (`CountersignError`), others in full.
    bases = ", ".join(
        qualname if module.startswith("agent_tool_confirm") else display
        for module, qualname, display in member.bases
    )
    out = heading(member, "") + fence(f"class {member.name}({bases})" if bases else f"class {member.name}")
    out += docstring(member) + source_link(member, ref)
    for child in members_of(member, own=True):
        if not is_public(child, None):
            continue
        if isinstance(child, doc.Function):
            out += function(child, f"{member.name}.", ref)
        elif isinstance(child, doc.Variable):
            out += variable(child, f"{member.name}.")
    return out


# Grouped the way TypeDoc groups the TypeScript reference; short entries before long ones.
GROUPS = [("Constants", doc.Variable), ("Functions", doc.Function), ("Classes", doc.Class)]


def module_markdown(name: str, ref: str) -> str:
    module = doc.Module.from_name(name)
    exported: list[str] | None = getattr(module.obj, "__all__", None)
    out = f"# {name}\n\n{docstring(module)}"
    members = [m for m in members_of(module, own=False) if is_public(m, exported)]
    for title, kind in GROUPS:
        group = sorted((m for m in members if isinstance(m, kind)), key=lambda m: m.name)
        if group:
            out += f"## {title}\n\n"
        for member in group:
            if isinstance(member, doc.Class):
                out += class_(member, ref)
            elif isinstance(member, doc.Function):
                out += function(member, "", ref)
            else:
                out += variable(member, "")
    return out.rstrip() + "\n"


def main() -> None:
    out = Path(sys.argv[1])
    ref = sys.argv[2] if len(sys.argv) > 2 else "main"
    out.mkdir(parents=True, exist_ok=True)
    for name in MODULES:
        (out / f"{name}.md").write_text(module_markdown(name, ref), encoding="utf-8")
    print(f"wrote {len(MODULES)} modules to {out}")


if __name__ == "__main__":
    main()
