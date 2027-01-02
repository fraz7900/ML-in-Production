"""Reviewer O: neighbours at the head, then the one fault that the slice's tests let through against my O5 only."""
import re

from run import YAARIAN, jest

SIGNED = YAARIAN / "apps/mobile/src/SignedInApp.tsx"
BEFORE = "if (removal.said && shownFriends.data?.items?.some("


def show(label: str, out: str) -> None:
    print("==", label)
    print("\n".join(re.findall(r"^(?:Tests: .*|FAIL .*|  ● .*)$", out, re.M)), flush=True)


show("neighbours at the head", jest(["openChatGone", "unfriendAskAgain", "pleaseUpdate", "f9ProfileLines", "l6AskedAlready", "requestsChat"])[1])
original = SIGNED.read_text()
assert original.count(BEFORE) == 1
try:
    SIGNED.write_text(original.replace(BEFORE, BEFORE.replace("shownFriends", "friends")))
    show("537: the unfiltered list, O5", jest(["zz-older-o"], "O5")[1])
finally:
    SIGNED.write_text(original)
