"""Run from the review worktree root. Check added IPv4 literals in the PR diff."""
import ipaddress
import re
import subprocess

diff = subprocess.check_output(["git", "diff", "origin/main...HEAD"], text=True)
for line in diff.splitlines():
    if line.startswith("+") and not line.startswith("+++"):
        for literal in re.findall(r"\b(?:\d{1,3}\.){3}\d{1,3}\b", line):
            address = ipaddress.IPv4Address(literal)
            assert address.is_loopback, f"Non-loopback address added: {address}"
