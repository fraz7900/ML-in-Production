# T-039 S4.4e: the last small pass before a person uses the phone test command

You built S4.4b; it passed its review at `cf805727` ("yes, tomorrow with two phones, after one run with the real Docker"). Findings F-T-039-1001 to 1006: `/home/fraz79/projects/paseo-trial-repo/data/reviews/s4-4b-opus-r1.json`; the reviewer's scripts: `ship/reports/review-artifacts/T-039/s4-4b-opus-r1/` in the same checkout.

- **Base:** new branch `agent/T-039-s4-4e-before-phones` from `cf805727`, in the folder named in the message. S4.4c (tests) goes on after this and is then put on top of it.

## Do (tests first)
1. **1001:** a refused start says its real cause and the way out, never a circle: a container with an old image or config, an unhealthy container, two containers. The tool never removes a container. For an old one it names in one line the command that a person can run themselves to remove exactly that stopped container (by its id), and says that nothing is lost by it. "More than one runs" only if more than one runs.
2. **1002, the Metro file:** full IPv6 addresses with a port, values beside colour codes (take the colour codes out first), escaped JSON, long random words that contain `/` or `.`, encoded and escaped home paths, passwords in addresses such as `postgres://name:password@host`. Whatever you do not catch stands in the text. One line at the top of the Metro file: "Made for the person who runs the test. Do not pass it on without looking through it."
3. **1003:** if the note beside the lock has disappeared while our run is still the one that started LiveKit, the clean-up says so and names the command to stop it by hand.
4. **1004:** the `pgrep` hint leads to one number that works; after Ctrl-C during the wait, the sentence does not blame Docker.
5. **1005:** an unfinished note from before S4.4a (no owner): `--stop` says that it cannot know whose LiveKit runs, and names the way by hand, instead of stopping it.

1006 goes into S4.4c, the owner comparison first.

## Limits
About 170 lines with tests; past 220 tell me first. The 24 endings once more at the end. No phone, `adb`, Docker, Metro or LiveKit. Everything else as in S4.4b: checks, commands, scratch, one push, text (`data/pr-t039-s4-4e-body.md`), no results of reviews.

Finish with a short message: head, lines, what each test proves, the endings, open points, **and the exact short list of commands for one run with the real Docker** (start with a token, state, stop with the token, start by hand, stop by hand; what must be seen after each).
