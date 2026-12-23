"""Design test 19: no program file can remove, rename, truncate, start a shell or write to Drive.

It reads the source, so it stops mistakes and not intent. Limit: of the names built from parts it reads only
joined literals ("r" + "m"), not those made with variables, f-strings, join or format.
"""

import ast

import pytest
from offload_stubs import TOOL

FORBIDDEN_NAMES = frozenset(
    "remove unlink rmdir rmtree removedirs rename renames renameat renameat2 truncate ftruncate move "
    "system popen getoutput getstatusoutput write_text write_bytes O_TRUNC eval exec getattr __import__ "
    "posix_spawn posix_spawnp".split()
)
FORBIDDEN_MODULES = frozenset("ctypes shutil importlib posix pty multiprocessing".split())
RCLONE_WORDS = frozenset({"lsjson", "rcat", "cat"})
# In a command line: programs that remove or are a shell, and words that make git or docker remove or change.
FORBIDDEN_PROGRAMS = frozenset("rm rmdir mv shred unlink truncate sh bash dash".split())
FORBIDDEN_WORDS = frozenset("rm rmi remove prune delete clean push reset checkout".split())


def _text(node):
    return node.value if isinstance(node, ast.Constant) and isinstance(node.value, str) else None


class _Joined(ast.NodeTransformer):
    """Reads "r" + "m" as "rm"."""

    def visit_BinOp(self, node):
        self.generic_visit(node)
        left, right = _text(node.left), _text(node.right)
        if isinstance(node.op, ast.Add) and left is not None and right is not None:
            return ast.copy_location(ast.Constant(left + right), node)
        return node


def _bad_command(node):
    if not isinstance(node, ast.List | ast.Tuple) or not node.elts:
        return False
    words = [_text(element) or "" for element in node.elts]
    return words[0].rsplit("/", 1)[-1] in FORBIDDEN_PROGRAMS or bool(FORBIDDEN_WORDS & set(words))


def _is_os(node):
    return isinstance(node, ast.Name) and node.id == "os"


def _bad_name(node):
    if isinstance(node, ast.Name):
        return node.id in FORBIDDEN_NAMES
    if not isinstance(node, ast.Attribute):
        return False
    started = _is_os(node.value) and node.attr.startswith(("exec", "spawn", "replace"))
    return node.attr in FORBIDDEN_NAMES or started


def _bad_import(node):
    if isinstance(node, ast.Import):
        return any(
            a.name.split(".")[0] in FORBIDDEN_MODULES or (a.name == "os" and a.asname) for a in node.names
        )
    if isinstance(node, ast.ImportFrom):
        return (node.module or "").split(".")[0] in FORBIDDEN_MODULES | {"os"}
    return False


def _bad_call(node):
    if not isinstance(node, ast.Call):
        return False
    if any(
        k.arg == "shell" and not (isinstance(k.value, ast.Constant) and k.value.value is False)
        for k in node.keywords
    ):
        return True
    func = node.func
    method = isinstance(func, ast.Attribute)
    # Path.replace takes one argument and overwrites; str.replace takes two.
    if method and func.attr == "replace" and len(node.args) == 1:
        return True
    opens = (isinstance(func, ast.Name) and func.id == "open") or (
        method and func.attr == "open" and not _is_os(func.value)
    )
    if not opens:
        return False
    position = 0 if method else 1
    modes = [k.value for k in node.keywords if k.arg == "mode"] + node.args[position : position + 1]
    # A mode that is not written out counts as a writing one.
    return any("w" in (_text(mode) or "w") for mode in modes)


def _rclone_uses(tree):
    allowed = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.List | ast.Tuple) and len(node.elts) > 1:
            first, second = node.elts[0], node.elts[1]
            if isinstance(second, ast.Constant) and second.value in RCLONE_WORDS:
                allowed.add(id(first))
    return [
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.Constant) and "rclone" in str(node.value) and id(node) not in allowed
    ]


def violations(source):
    tree = _Joined().visit(ast.parse(source))
    checks = (_bad_name, _bad_import, _bad_call, _bad_command)
    found = [node for node in ast.walk(tree) if any(check(node) for check in checks)]
    return sorted({getattr(node, "lineno", 0) for node in found + _rclone_uses(tree)})


def program_files():
    for path in sorted(TOOL.rglob("*")):
        if not path.is_file() or {"tests", "__pycache__"} & set(path.relative_to(TOOL).parts):
            continue
        if path.suffix == ".py" or b"python" in path.read_bytes().split(b"\n", 1)[0]:
            yield path


def test_no_program_file_can_delete_overwrite_or_start_a_shell():
    files = list(program_files())
    programs = {"collect", "classify", "report", "rules.py", "offload_common.py", "offload_text.py"}
    assert programs <= {path.name for path in files}
    assert {path.name: violations(path.read_bytes()) for path in files if violations(path.read_bytes())} == {}


def test_programs_without_an_ending_are_executable_so_that_the_linter_hooks_see_them():
    """`ruff check .` passes them by; the hooks that check.sh runs know them as Python by these two marks."""
    programs = [path for path in program_files() if not path.suffix]
    assert {path.name for path in programs} == {"collect", "classify", "report"}
    for path in programs:
        assert path.stat().st_mode & 0o100, path.name
        assert path.read_bytes().startswith(b"#!/usr/bin/env python3\n"), path.name


@pytest.mark.parametrize(
    "source",
    [
        "import os\nos.remove('x')",
        "import os\ngone = os.unlink",
        "from os import unlink",
        "import os as system_calls",
        "import os\nos.replace('a', 'b')",
        "path.replace('b')",
        "path.rename('b')",
        "path.rmdir()",
        "import shutil",
        "import ctypes",
        "import subprocess\nsubprocess.run('ls', shell=True)",
        "import os\nos.system('ls')",
        "import os\nos.execv('a', [])",
        "open('x', 'w')",
        "open('x', mode='r+w')",
        "path.open('wb')",
        "open('x', mode)",
        "path.write_text('')",
        "import os\nflags = os.O_TRUNC",
        "handle.truncate(0)",
        "getattr(os, 'un' + 'link')('x')",
        "run(['rclone', 'delete', 'x'])",
        "run(['rclone', word, 'x'])",
        "command = 'rclone purge'",
        "run(['rm', '-r', path])",
        "run(['/bin/sh', '-c', line])",
        "run(['git', 'worktree', 'remove', path])",
        "run(['docker', 'rm', name])",
        "run(['r' + 'm', path])",
        "command = 'rc' + 'lone purge'",
    ],
)
def test_the_scan_finds_each_forbidden_form(source):
    assert violations(source)


@pytest.mark.parametrize(
    "source",
    [
        "'a-b'.replace('-', '_')",
        "open('x', 'rb')",
        "open('x')",
        "path.open()",
        "run(['rclone', 'lsjson', 'x'])",
    ],
)
def test_the_scan_lets_harmless_forms_pass(source):
    assert not violations(source)
