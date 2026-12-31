# The old points, looked up by reviewer O at edfa284ee

Lines are those of `infra/server/yaarian.sh`. "Row" is a row of `scripts/server-command.test.ts`.

| Id | Now | Because of, or held by |
|---|---|---|
| 1130 | gone | The rule is asked a second time at 289, before `launch` sets a mark. Row "a migration that commits while the server stops" ends with marks `b,y`, not `a` |
| 1131, 1150 | gone | `status` uses `preconditions` (316, 351). Row "settings that name another image" and its `status` row; planted fault 8 is seen |
| 1132 | gone | Same. Rows "Postgres not healthy", "Redis never started"; real Docker: Redis stopped, and paused |
| 1133 | still there in a new form | F-T-051-1281 |
| 1134 | gone | `status` no longer says that a version failed |
| 1135, 1151 | gone | `verdict` ends with 2 for an unreadable image, `status` with 1. `status` rows of the three unreadable images; real Docker, image `u` |
| 1136 | gone for a call that fails, not for one that hangs | `answers` has its own code 3, which passes through the real `compose exec`. The hanging case is F-T-051-1279 |
| 1137 | gone | Restarts count only in `await`, for the new container. Row "restarts of the old server do not count" |
| 1138, 1154 | gone | Nothing is settled before the rule. Each run of the table checks "Nothing was changed" against the calls. Another false word: F-T-051-1278 |
| 1139, 1162 | gone | The fault names the image; the README has the way out. Row "a started image that cannot be read" |
| 1140 | gone | `{{if .State.Health}}` at 117. Row "Redis never started" (not tried on real Docker) |
| 1141 | gone | Step 3 asks for exactly one container (279). Row "a second container"; real Docker, created and ended |
| 1142 | partly still there | Other faults now stay unseen: F-T-051-1280 |
| 1152, 1225 | gone | `was` is decided once (276 to 278); no later question changes it |
| 1153 | gone | `used`, `:live` and the target are marked before `rm` (260). Cut rows and my walks. The order of those two lines is not held by a row (1280) |
| 1155 | gone | 212 to 219 ask every counting image. My probe P8, both orders. No row holds it (1280) |
| 1156 | gone | `load` checks each row and the exit code (180 to 187). Row "a checksum that fails" |
| 1157 | gone | `SECONDS < deadline` after the answer (250). Row "an answer that comes after the time limit" |
| 1158, 1159 | gone | The marks that were settled no longer exist |
| 1160 | gone | There is no previous version to record; the cut rows check what runs in the end |
| 1161 | gone | Row "what starts is not the image asked for" leaves a container of another image |
