# T-055 slice 3: the bio and the question in the app

Spec: `tasks/T-055.md` in the main checkout (`/home/fraz79/projects/paseo-trial-repo`, read only). App only: `projects/yaarian/apps/mobile/**`.

**Branch:** `agent/T-055-b3-app` from `33f847da`; merge the contract `cbc54ab7` (`agent/T-055-0-contract`) into it plainly, then `npm run build:shared` in `projects/yaarian`. You never change `packages/shared/**` or `services/**`; if the contract cannot stand, stop and say so. The server part is built at the same time by somebody else: your tests use the app's simulated server.
**The new look (T-054) is built at the same time.** Use the basic parts of `src/ui/kit.tsx` as they are, add no colours and no styles of your own; the look comes over your screens later. Another builder changes `DiscoveryScreen.tsx`, `SignedInApp.tsx` and `useResync.ts` (T-052 A7h): touch them as little as you can.

## What a person can do
1. **Write a bio.** On the profile setup, and later from Settings with "Edit your profile" (new: today a profile cannot be changed after the setup; the same screen, filled with what is saved, with languages, interests and the bio). A field "About you", under it: "A few words. Everybody who finds you can read this." and the count "43 of 160". The text is made tidy with `tidyBio` when it is saved, never under the person's fingers.
   What is wrong is said with one sentence, from `bioProblem`: `too_long`: "That is too long. Please make it shorter."; `contact`: "Please leave out links, addresses and phone numbers. You can share them in a chat with a friend."; `characters`: "This text has signs that cannot be shown. Please type it again." An empty field takes the bio away (`null`). Nobody has to write one.
   A failed saving loses no word. The words are not kept anywhere on the phone except in the open form.
2. **Read a bio** on the card in the search (two lines at most, the rest on the profile) and on the profile. It is always one plain text: nothing in it becomes a link, and it is read out after the name.
3. **Ask a question.** On a profile, beside today's request: "Ask a question". It opens the list of the ten questions (`INTRO_PROMPTS` with `kind: "question"`); a tap chooses, a second one ("Send") sends. It is an ordinary friend request: the same limits, answers, sentences and "already sent" as today. Today's hellos stay where they are. While friend calls are not possible, the hello `voice_later` is not offered.
4. **Get a question.** In the requests it stands as the text of the request, as today's prompts do. Whoever accepts a request with a question lands in the chat; the other one finds it there. Requests with a hello behave as today.
5. **The question on top of the chat:** from `Friendship.opener`: "You asked: ..." or "<name> asked: ...", above the first message, not a message (no time, no report on it, not counted anywhere). It stays when the chat is read again and goes with the chat.

## Rules that stand
- No free text before an acceptance. An app that gets a card without a bio, a friendship without an opener or an unknown prompt id shows no error and no empty line; an unknown prompt says "Would like to connect".
- Guards against double taps, "nothing spoken beneath a cover", labels and roles for screen readers, and closing of a profile or chat whose person is gone hold on the new parts too (see how `ProfileScreen`, `RequestsScreen`, `ConfirmScreen` do it).
- The report form on a profile stays as it is; the server keeps the bio by itself.

## Tests
First commit: tests, red. Then the smallest change. Tests in the app's style plus the walk with the real React (`__tests__/walk.test.ts`): every new screen and state is in it. Faults of your own, each red: the tidy text not sent, `null` not sent, a wrong sentence, two sendings, the opener shown for the wrong person, words lost after a failure.

At most 400 lines with tests; past 450 cut into two (1 and 2 first, then 3 to 5) and say so. Run: `npm run typecheck`, `npm run lint`, `npm test -w @yaarian/mobile -- --maxWorkers=4` (once at the end), `bash scripts/check.sh`.
**Commands:** short plain ones, one step each; no heredoc, no `sed` or `perl` for edits, no variable in a redirect, no `rm` or `mv`, no `git checkout` of files, never `npx`; output files only in `data/` of your folder. A block by the command guard (dcg): stop that step, report code and command, do not reach the same thing in another way. No install, no container, no pull request, no push to `main`, no force-push. The repository is public: no personal details. Never touch the folders `t-039-201-review-opus` and `t-039-s4-3-computer`.
Commit messages end with `Co-Authored-By: Gemini Helium <noreply@google.com>`. Put the text for the pull request into `data/pr-t055-b3-body.md`.

**Before you build:** read, then write me in at most 15 lines how you understood it, which files you will touch and what is unclear, with your recommendation for each point. I answer, then you build.
