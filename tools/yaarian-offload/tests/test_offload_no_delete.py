"""Design test 19: no program file can remove, rename, truncate, start a shell or write to Drive.

It works from lists of what is allowed: the files of the tool, the modules, the functions of `os`,
`subprocess` and `sys`, the places that start a program, and the first words of each command. Next to them
stand the older lists of what is forbidden. It reads the source, so it stops mistakes and not intent.
Limits: of the names built from parts it reads only joined literals ("r" + "m"), and it cannot tell what an
object is, so a method that changes files is known by its name alone.
"""

import ast
import sys

import pytest
from offload_stubs import TOOL

ALLOWED_MODULES = frozenset(
    "argparse dataclasses datetime email.utils fnmatch hashlib json os pathlib pwd re stat subprocess sys "
    "offload_common offload_text rules".split()
)
# A module in this table is used only as `module.name`, never passed on or reached through another one.
ALLOWED_ATTRIBUTES = {
    "os": frozenset(
        "O_CREAT O_DIRECTORY O_EXCL O_NOFOLLOW O_RDONLY O_WRONLY close environ fsdecode fsencode fsync "
        "getuid listdir listxattr lstat open path readlink stat stat_result write".split()
    ),
    "subprocess": frozenset("run DEVNULL SubprocessError CompletedProcess".split()),
    "sys": frozenset("argv executable exit path stderr".split()),
}
# Where a program may be started: (file, function).
START_SITES = frozenset({("collect", "call"), ("classify", "main"), ("rules.py", "git")})
RUN_KEYWORDS = frozenset("capture_output check env input stdin timeout".split())
# The first words of a command that goes through collect's wrappers; None stands for a value.
COMMANDS = (
    ("git", "-C", None, "ls-remote"),
    ("gh", "pr", "list"),
    ("docker", "ps"),
    ("docker", "inspect"),
    ("curl", "--silent"),
)
PROGRAMS = frozenset("git gh docker curl bwrap".split())
# The first words of a command that goes through rules.git.
GIT_WORDS = frozenset("status ls-files rev-parse symbolic-ref for-each-ref cat-file rev-list".split())
GIT_PAIRS = frozenset({("config", "--get"), ("config", "--list"), ("worktree", "list")})

FORBIDDEN_NAMES = frozenset(
    "remove unlink rmdir rmtree removedirs rename renames renameat renameat2 truncate ftruncate move "
    "system popen getoutput getstatusoutput write_text write_bytes O_TRUNC touch chmod lchmod symlink_to "
    "hardlink_to link_to __dict__ __globals__ __builtins__ __subclasses__".split()
)
FORBIDDEN_BUILTINS = frozenset(
    "eval exec compile getattr setattr delattr vars globals locals breakpoint __import__ __builtins__".split()
)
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
    python = ast.unparse(node.elts[0]) == "sys.executable" and words[1:2] != ["-I"]
    return python or words[0].rsplit("/", 1)[-1] in FORBIDDEN_PROGRAMS or bool(FORBIDDEN_WORDS & set(words))


def _is_os(node):
    return isinstance(node, ast.Name) and node.id == "os"


def _bad_name(node):
    if isinstance(node, ast.Name):
        return node.id in FORBIDDEN_BUILTINS | {"unlink", "rmtree"}
    if not isinstance(node, ast.Attribute):
        return False
    if node.attr in ALLOWED_ATTRIBUTES:  # `common.os` reaches a module past its list
        return True
    if isinstance(node.value, ast.Name) and node.value.id in ALLOWED_ATTRIBUTES:
        return node.attr not in ALLOWED_ATTRIBUTES[node.value.id]
    return node.attr in FORBIDDEN_NAMES


def _bad_import(node):
    if isinstance(node, ast.Import):
        return any(
            a.name not in ALLOWED_MODULES or (a.name in ALLOWED_ATTRIBUTES and a.asname) for a in node.names
        )
    if isinstance(node, ast.ImportFrom):
        return node.module not in ALLOWED_MODULES - set(ALLOWED_ATTRIBUTES)
    return False


def _bad_call(node):
    if not isinstance(node, ast.Call):
        return False
    if any(k.arg in ("shell", "executable") for k in node.keywords):
        return True
    func = node.func
    method = isinstance(func, ast.Attribute)
    # str.replace takes two arguments; anything else called `replace` may overwrite a file.
    if method and func.attr == "replace" and len(node.args) < 2:
        return True
    opens = (isinstance(func, ast.Name) and func.id == "open") or (
        method and func.attr == "open" and not _is_os(func.value)
    )
    if not opens:
        return False
    position = 0 if method else 1
    modes = [k.value for k in node.keywords if k.arg == "mode"] + node.args[position : position + 1]
    # A mode that is not written out counts as a writing one.
    return any(set("wax+") & set(_text(mode) or "w") for mode in modes)


def _bare_modules(tree):
    reached = {id(node.value) for node in ast.walk(tree) if isinstance(node, ast.Attribute)}
    return [
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.Name) and node.id in ALLOWED_ATTRIBUTES and id(node) not in reached
    ]


def _bad_write_flags(tree):
    """Writing is allowed only into a file that the same call creates: O_EXCL."""
    safe = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and ast.unparse(node.func) == "os.open" and len(node.args) > 1:
            flags = list(ast.walk(node.args[1]))
            if any(isinstance(flag, ast.Attribute) and flag.attr == "O_EXCL" for flag in flags):
                safe |= {id(flag) for flag in flags}
    return [
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.Attribute) and node.attr in ("O_WRONLY", "O_CREAT") and id(node) not in safe
    ]


def _bad_starts(tree, file):
    """`subprocess.run` only in the known places, and only with the plain keywords."""
    allowed = set()
    for function in ast.walk(tree):
        if isinstance(function, ast.FunctionDef) and (file, function.name) in START_SITES:
            for node in ast.walk(function):
                if isinstance(node, ast.Call) and {k.arg for k in node.keywords} <= RUN_KEYWORDS:
                    allowed.add(id(node.func))
    return [
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.Attribute)
        and ast.unparse(node) == "subprocess.run"
        and id(node) not in allowed
    ]


def _words(node, assigned, seen=()):
    """The words a command begins with, as far as they are written out; None for a value."""
    if isinstance(node, ast.Name) and node.id not in seen:
        found = [_words(value, assigned, (*seen, node.id)) for value in assigned.get(node.id, [])]
        return found[0] if found and all(found) else []
    if not isinstance(node, ast.List):
        return []
    words = []
    for element in node.elts:
        if isinstance(element, ast.Starred):
            words += _words(element.value, assigned, seen)
        else:
            words.append(_text(element))
    return words


def _commands(node, assigned):
    """The word lists that an argument can stand for."""
    if isinstance(node, ast.Name):
        return [_words(value, assigned, (node.id,)) for value in assigned.get(node.id, [])]
    return [_words(node, assigned)]


def _known_command(words):
    return any(
        len(words) >= len(start)
        and all(want in (None, word) for want, word in zip(start, words, strict=False))
        for start in COMMANDS
    )


def _bad_words(tree):
    """The commands that go through a wrapper: their first words must be on the list."""
    assigned, forwarded, found = {}, set(), []
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name):
                    assigned.setdefault(target.id, []).append(node.value)
                    if target.id in ("argv", "command") and isinstance(node.value, ast.List):
                        first = node.value.elts[:1]
                        if first and _text(first[0]) is not None and _text(first[0]) not in PROGRAMS:
                            found.append(node)
        if isinstance(node, ast.FunctionDef) and node.name in ("call", "output"):
            forwarded |= {argument.arg for argument in node.args.args}
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        name = ast.unparse(node.func)
        if name in ("git", "rules.git"):
            word, next_word = [_text(a) for a in [*node.args, None, None][1:3]]
            if word not in GIT_WORDS and (word, next_word) not in GIT_PAIRS:
                found.append(node)
        if name in ("call", "output") and node.args:
            commands = _commands(node.args[0], assigned)
            # A wrapper may pass its own parameter on.
            handed_on = ast.unparse(node.args[0]) in forwarded
            if not all(map(_known_command, commands)) or not (commands or handed_on):
                found.append(node)
    return found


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


def violations(source, file="other.py"):
    tree = _Joined().visit(ast.parse(source))
    checks = (_bad_name, _bad_import, _bad_call, _bad_command)
    found = [node for node in ast.walk(tree) if any(check(node) for check in checks)]
    found += _bare_modules(tree) + _bad_write_flags(tree) + _bad_starts(tree, file)
    found += _bad_words(tree) + _rclone_uses(tree)
    return sorted({getattr(node, "lineno", 0) for node in found})


def _tool_files():
    for path in sorted(TOOL.rglob("*")):
        if path.is_file() and not {"tests", "__pycache__"} & set(path.relative_to(TOOL).parts):
            yield path


def _is_python(path):
    if path.suffix:
        return path.suffix == ".py"
    return path.read_bytes().startswith(b"#!/usr/bin/env python3\n")


def program_files():
    return [path for path in _tool_files() if _is_python(path)]


def unknown_files():
    """A file that is neither Python nor the path list is not read by the scan, so it must not be there."""
    names = [path.relative_to(TOOL).as_posix() for path in _tool_files() if not _is_python(path)]
    return [name for name in names if name != "paths.json"]


def test_no_program_file_can_delete_overwrite_or_start_a_shell():
    files = program_files()
    programs = {"collect", "classify", "report", "rules.py", "offload_common.py", "offload_text.py"}
    assert programs <= {path.name for path in files}
    found = {path.name: violations(path.read_bytes(), path.name) for path in files}
    assert {name: lines for name, lines in found.items() if lines} == {}
    assert unknown_files() == []


def test_programs_without_an_ending_are_executable_so_that_the_linter_hooks_see_them():
    """`ruff check .` passes them by; the hooks that check.sh runs know them as Python by these two marks."""
    programs = [path for path in program_files() if not path.suffix]
    assert {path.name for path in programs} == {"collect", "classify", "report"}
    for path in programs:
        assert path.stat().st_mode & 0o100, path.name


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
        # F-T-046-109, the reviewer's forms
        "open(path, 'r+b').write(b'')",
        "import os\nos.open(path, os.O_WRONLY)",
        "import os\nos.link(a, b)",
        "import os\nos.symlink(a, b)",
        "import subprocess\nsubprocess.run('rm -rf x'.split())",
        "import subprocess\nsubprocess.run(['find', p, '-delete'])",
        "import subprocess\nsubprocess.run(['git', 'restore', '.'])",
        "import subprocess\nsubprocess.run(['git', 'gc', '--prune=now'])",
        "import subprocess\nsubprocess.run(['git', 'stash'])",
        "import subprocess\nsubprocess.run(['python3', '-c', code])",
        "import asyncio\nasyncio.create_subprocess_shell(line)",
        "import os\nvars(os)['re' 'move'](p)",
        "from operator import methodcaller\nmethodcaller('unlink')(p)",
        "p.replace(target=q)",
        "import tempfile\ntempfile.TemporaryDirectory(dir=p)",
        # the doors around the lists of what is allowed
        "import os\nalias = os",
        "import offload_common as common\ncommon.os.environ",
        "import sys\nsys.modules['os']",
        "open('x', 'a')",
        "path.chmod(0)",
        "path.symlink_to(other)",
        "import subprocess\nsubprocess.Popen(argv)",
        "[sys.executable, '-c', code]",
        "git(folder, 'stash')",
        "git(folder, 'config', '--unset', 'x')",
        "git(folder, 'worktree', 'prune')",
        "git(folder, word)",
        "output(['docker', 'stop', name])",
        "output(['find', '.'])",
        "argv = ['gh', 'pr', 'close']\noutput(argv)",
        "argv = ['find', '.']",
        "output(line.split())",
    ],
)
def test_the_scan_finds_each_forbidden_form(source):
    assert violations(source)


@pytest.mark.parametrize(
    "name,text",
    [("helper", '#!/bin/sh\nrm -rf "$1"\n'), ("helper.sh", "true\n"), ("notes.md", "x\n"), ("x.so", "")],
)
def test_a_file_of_an_unknown_kind_in_the_tool_folder_fails(tmp_path, monkeypatch, name, text):
    monkeypatch.setattr(sys.modules[__name__], "TOOL", tmp_path)
    (tmp_path / name).write_text(text)
    assert unknown_files() == [name]


@pytest.mark.parametrize(
    "source",
    [
        "'a-b'.replace('-', '_')",
        "open('x', 'rb')",
        "open('x')",
        "path.open()",
        "run(['rclone', 'lsjson', 'x'])",
        "git(folder, 'worktree', 'list', '--porcelain')",
        "output(['docker', 'ps', '-aq'])",
        "import os\nos.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)",
    ],
)
def test_the_scan_lets_harmless_forms_pass(source):
    assert not violations(source)
