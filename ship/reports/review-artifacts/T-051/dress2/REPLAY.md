# T-051 second outside-test rehearsal • 2026-12-30

Head `bbf8e1e2e6c8d57d475ebf5d136f1e0555557e2b`. Product source matches main `085d363a5a3d370db61b115254d86c8c6762c21b` at the final comparison. No product or tracked files changed. The project-specific brief requests the deliverables here in ignored scratch.

## Repeating the test

Use a disposable Linux test host with Node 24 (here 24.21.0), npm (11.19.0 here), flock, Python 3.11+ for a PTY, PostgreSQL on loopback 5433 and Redis on loopback 6379 with logical database 9 reserved for this run. Reserve 29541 and 29542. Use a fresh worktree. Copy only the rehearsal scripts into `data/dress2` after creating it. Do not copy env files or logs to a new host. The scripts assume the local Compose administrator and port. On a rented machine supply its administrator connection in db.cjs through local secret management and keep the services private. Never put the development password into service on a rented host. The scripts use the maintenance database only to create and drop the two named databases and their owner.

From the root of that disposable worktree, run the following commands.

```sh
git switch --detach bbf8e1e2e6c8d57d475ebf5d136f1e0555557e2b
git rev-parse HEAD
mkdir -p data/dress2
# Put db.cjs, run.cjs, terminal.py, audit.py and settings.sh here.
cd projects/yaarian
npm ci --ignore-scripts
flock -w 7000 /tmp/yaarian-tests-a.lock npm run build -w @yaarian/backend
cd ../..
node data/dress2/db.cjs setup
flock -w 7000 /tmp/yaarian-tests-a.lock node data/dress2/run.cjs chats
flock -w 7000 /tmp/yaarian-tests-a.lock node data/dress2/run.cjs all
python3 data/dress2/audit.py
node data/dress2/db.cjs drop
```

The local run reused node_modules after comparing its hidden lockfile with package-lock.json. No version mismatch or missing required package was found. No install was run. On this host the build was done before provisioning. The first launch was chats, then the second database. While debugging the harness I repeated cases with `node data/dress2/fresh.cjs chats` or `node data/dress2/fresh.cjs all` under the lock before the corresponding run. These commands drop and recreate only the named test database after checking its owner. They are unnecessary on a first run. The final clean pair ran all then chats, serially, each with new empty tables, newly issued codes and new client identities. No seed, machine clock change, Redis flush, external hosting or paid service. Rate counters expire normally.

## README walkthrough

1. The provided host had no createuser or createdb. The SQL equivalent in db.cjs made a random password, created the ordinary LOGIN role yaarian_dress2_role and set it as owner of yaarian_dress2_test and yaarian_dress2all_test. No administrator credentials enter the server. On a rented host install the PostgreSQL client utilities and select the correct administrator host, port and user before using the printed commands.
2. The script extracts the sample from the backend README and fills in random values. The two mode-0600 env files live only in ignored scratch for this exercise. For an actual deployment keep them outside the checkout. Use a clean environment in both terminals. The first file uses staging, ERASING=chats and no FILES setting. The second adds FILES=off, changes the database and selects all. Before all, a preview launch explicitly selects chats to migrate and run check and dry-run. No persistent deployment setting was changed.
3. Use Node 24 and npm in projects/yaarian. After building, the server and all operator commands run in projects/yaarian/services/backend. Below are equivalent manual invocations for a fresh ordinary outside-test deployment with the sample ports. Each terminal needs a clean environment because already exported settings override Node's env file. The automated test holds the lock around the whole server and staff sequence and uses absolute env paths.
   
```sh
env -i PATH="$PATH" node --env-file=/srv/yaarian/server.env dist/index.js
# Second terminal, same working directory
curl -fsS http://127.0.0.1:3000/readyz
env -i PATH="$PATH" node --env-file=/srv/yaarian/server.env dist/safety/erase/main.js check
env -i PATH="$PATH" STAFF_NAME=s1 node --env-file=/srv/yaarian/server.env dist/staff/main.js
env -i PATH="$PATH" node --env-file=/srv/yaarian/server.env dist/safety/erase/main.js dry-run
```

4. All intended running configurations reached HTTP 200 on /readyz before any registration. The test used fetch for the same GET. The built server migrated 46 files. At the staff terminal choose 3, no, new, then Enter after copying each code. For a returning tester choose 4, the old handle, then code. Only single-use issued codes travel in the header without spaces. The test does not save the codes.
5. For the isolated README reproduction after setup, run `bash data/dress2/settings.sh` separately from the successful sequence. It intentionally exits 1. Existing INVITATION_REQUIRED=false and ERASING=off win over the sample. This just loads configuration and makes no connection. Steps 1 and 3 need the tools above. Step 2 can silently use the wrong settings. Steps 4 and 5 worked once those prerequisites were met.

## What was exercised

- Real HTTP and WebSocket clients A to D. Missing, wrong and consumed codes returned 403 invitation_required. Four good codes returned 201. A used phone returned 409 with Existing-Account. Link, email address and telephone bios returned 400. Discovery showed three other people. The fixed tea question survived acceptance. A decline worked. The disabled voice prompt returned 400. B recovered the missed message from REST after disconnect.
- After warm-up, even with mutual consent, creating a friend call returned 409. Reads, actions and tokens on a well-formed absent ID returned 404. Practice returned practice_off even with requestsOn true, no listed requests, 409 on create and 404 for unknown IDs and actions. No calls, requests to talk or ringing events appeared. The documented consent and receiveCalls fields remain preferences. No live calls were seeded. File GET and POST probes returned 404 with the flag absent and off. No file kind is mounted.
- Staff used a real PTY to read reports, empty D's bio, suspend, lift, ban, lift and close the report with a decision. The bio disappeared on GET with the socket still open. Suspension and ban each closed D's socket with 1008. Ordinary reads returned 403 suspended and the status route distinguished suspended and banned with the selected reason. Lifting restored the original session. A blocked D. B reported A's message and C reported A's profile.
- The test held SHARE locks in its own transaction until three PostgreSQL backends were waiting behind it, sent SIGTERM to the child PID, then released the locks. C's message to B, B's request to D and A's deletion each succeeded and were found exactly once after restart. B, C and D reused their keys. A got 401 except for the matching deletion retry. B lost access to the old chat and profile. A needed an invitation and used a linked code on the same installation, rejoined as R with no friendships, and the block carried over.
- SQL ages A's closure, creation date, deletion receipt including its deadline and sign-in window, and A's requests. It does not simulate the passage of time for unrelated rows, messages or report evidence. The resulting artificial dates should not be used to assess chronology on staff screens. The first post-shift check deliberately exits 1 for an overdue sign-in hash. Full erasure also has late work. No go-on, direct deletion or manual invocation of an erase step was used.

## Interpreting the evidence

The final runs begin at trace.log line 778 (all with preview) and 1029 (chats). Earlier trace entries document harness corrections. server.log holds every server line, lines.log groups by run after removing durations, and staff.log holds the PTY screens with invitation codes redacted. Synthetic staff screens contain the submitted test content by design.

- In the last chats case, 4,764 distinct well-formed unknown bearer keys received 401 in a 30-second window, peaking at 163 starts in a rolling second. All 90 simultaneous chat sends and 90 recipient history checks succeeded. Each socket saw 60 distinct message IDs matching the HTTP replies exactly, 30 sent and 30 received. My first count of 30 total was an error in the test. chat.ts line 62 delivers to both sender and recipient. No duplicate events were found.
- The chats run moved dates back 50 hours. The preview identified 72 messages on two pairs. The all run used 678 hours and identified 13 messages on two pairs, three requests, eight consent-related rows on two pairs, one profile, two later friendship deletions and one later completion. Both runs ended with a successful check. In chats the profile, requests, bare pairs and consent state remained. In all the account retained its reserved handle, dates and receipt, with empty profile, no sign-in hash, and both erasure stamps. Both confirmed that the hash expired and the old deletion retry then returned 401.
- The final snapshots await every query and require arrays. Both original and carried block rows are checked individually for their exact endpoints and compared before and after. A development version of the chats harness omitted one await and its block comparison was invalid. The first all run used Promise.all, then stopped on the survivor comparison. I reran both modes on fresh databases. In all, only accounts.used changed for B, C and D, from no to reached, exactly as request-step.ts and auth/replace.ts require to remember usage when the requests disappear. The test compares every other field plus surviving sessions, requests, friendship, messages, blocks, reports and staff log entries. The unaffected chat and pending request still loaded, and a new message arrived over the reconnected socket.
- Staff saw deletion and no current bio before linked registration. After registration the current account and its bio appeared with a newer-account label. My first expectation that the deletion label would persist was incorrect (staff/report.ts, viewOf). The retained message and bio remained readable in both cases. After full erasure the old interests and languages were marked no longer stored. B and C received 404 for the old profile and chats. D still could not see R.
- A pg deprecation warning came from the first all harness queuing concurrent snapshot queries on one client. The final version awaits them serially. No such warning came from the built server.

- Every server stdout and stderr line was scanned against test markers and secrets and grouped by exact contents except duration. audit.py validated the fields and I checked all distinct output groups. There were 20,347 lines including the earlier attempts, 121 in the final all run with preview and 5,063 in the final chats run including startup refusals. No private data or unexplained warning. The local build reports commit unknown. The two erase_late notices follow the two artificial 678-hour shifts. FILES=on exited 1 with files_limit_setting_required without limits and files_not_built with both supplied.

## Scope and verdict

No real phones, mobile UI, hosted network, image, full-week soak, live rooms, push, actual file transfers or full CI suite. No existing calls were available for erasure. The named rehearsals used real server processes, HTTP, WebSockets and PostgreSQL with Redis database 9. The 30-day deadline still needs manual handling of remaining account contents if the operator stays on chats.

PASS. Four invited testers could use this backend for a week for profiles, friends and chat with the documented outside-test settings loaded in clean environments.
