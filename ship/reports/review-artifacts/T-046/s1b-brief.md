# T-046 S1b: `report`, the first list for the user

You know this tool; no read-back. New branch `agent/T-046-s1b-report` from `4702a3cc` (S1a part 4; a fresh Opus reviews parts 1 to 4 meanwhile, so do not change them; what must change in them goes into YOUR branch as a commit of its own and into your message).
Design: `git show 7bb03ffd:docs/offload.md`: sections 3 (last two paragraphs), 10 (formats), 11 (row S1b), test 15 (names) and 19. The user decided D-349: this list first, then they decide whether anything more is built. So the list must answer that question for a person who is not a developer.

## Build
1. `report --run RUN`: reads `D/class/<run>.json`, writes `D/list/<run>.json` and `.txt` as in section 10; changes nothing else. Sizes for every item (`bytes`, `packages_bytes`: one consistent way of measuring, the space on the disk, named in the file); `folders` with hashes for cold items; `data` as in section 3.
2. **`detail` says which path belongs to which reason** (your point): a list per reason. Correct the format in both files and tell me the sentence for the design.
3. **`unknown_ignored` does not fire on a path inside a package folder** (your point: 201 of 202); the packages have their own reason.
4. **The `.txt` for the user, one page first, details after it:**
   - at the top in plain English: how many folders there are, how much space they take, how much of it are installed packages (deleted, never moved), how much could be moved today, and how much of that is on GitHub already;
   - what holds the others back, by reason in plain words, with number and size, biggest first;
   - what would become free by itself in the next 7 and 30 days if nothing changes, if the facts allow it; otherwise the sentence that they do not;
   - then the cold ones by name with size and last use; the unusual names in `data/`; the limits (named Docker volumes; secrets under ordinary names).
   No word like "cold", "worktree" or "inode" in the first page without an explanation.
5. The stray folder that is no worktree is named as such, with its size and owner; nothing is done with it.

About 350 lines with tests, red first, test 19 included; 100,000 files give a list under 1 MB. Then one real, read-only run with `--state` in your own `data/`, and put the first page of the `.txt` into your message, word for word.
Checks, pushing and commands as before (D-331; no heredoc, no `rm` or `mv`); no pull request; text into `data/pr-s1b-body.md`.
