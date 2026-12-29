test: two worlds, a block and a deletion, tell the other person the same (T-052 S7, slice 2)

`safety/erase/s7-worlds.test.ts` (267 lines). Tests only, no product code. Needs the world of the stack below it.

Two worlds are alike but for one thing: five people block L, or the same five delete their accounts. On days 1, 3, 15, 17, 27, 28 and 30 everything L gets is compared:

- the status, headers (without date, request id and length) and body of every route L can call about another person, or that lists people, chats, requests, calls or reports, before and after L's own tries to write;
- the events L's socket receives (an old and a new app), and the pushes and rings the server hands on for L.

The routes are read from the running app, so a new route that nobody asks turns the test red. The routes left out are listed in the file with their reason.

One function removes what differs by chance: ids and handles become the story's names, one to one (an unnamed id, receipt or UUID is numbered where first seen), a time becomes its age in whole hours, and the discovery list (ordered by random account ids) is sorted. Events and pushes are sorted, because the server sends them concurrently.

Not vacuous: the test asks that the friend who stayed is listed, has a profile and a chat, that L's own request is listed until it is erased, and that an event arrived; and that the job erased the deleted person's profile but not the blocker's.

Result: green, no difference. About 115 s, mostly the fixed 2 s deadline of the version 3 consent routes. Their three reads run two at a time, because the app gives one account two database slots and such a read keeps its slot for the 2 s; writes run one by one and no read moves across a write.

Planted faults (each proven loaded, then taken back; none is committed):

| Fault | Red by |
| --- | --- |
| 15 a profile route answers 410 for a closed account | `70 answers differ between the worlds` |
| 16 the friend list stops filtering closed accounts | `10 answers differ between the worlds` |
| 17 one event more, only when an account is deleted | `day 1: as many answers: expected 101 to be 95` |
| 18 reports of an old message end earlier after a deletion (seen by the look at hour 47) | `1 answers differ between the worlds` |
| 19 a header that only a closed account gets | `70 answers differ between the worlds` |

Time: nothing waits and no clock is changed; the stored times of each world's own schema are moved back, as in slice 1.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
