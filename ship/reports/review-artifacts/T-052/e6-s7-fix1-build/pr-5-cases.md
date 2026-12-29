test: fixed stories for states the seeded run does not reach (T-052 S7, slice 5)

`safety/erase/s7-cases.test.ts` (97 lines). Tests only, no product code. Needs the four slices below it.

The model and the commit watcher of slice 1 look at every commit here too. Each story asserts the sentence of the design it is for.

- A suspension alone erases nothing: not a chat after 80 hours, not a profile after 29 days.
- Somebody deleted while suspended is finished and stays barred; a full profile is emptied, quiet hours too; `used` is set by the profile step for somebody with a saved profile and no request.
- The question that opened a chat goes with the chat, between two living people too. An hour before hour 48 (a chat) and hour 384 (a request) the row is there, half an hour after it is gone.
- A room that settles after day 30: the call and the bare friendship go, and the account is finished.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
