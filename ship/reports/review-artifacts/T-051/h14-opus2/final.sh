#!/usr/bin/env bash
# Usage: final.sh reports   two urgent reports of one person about another; the guide's words for several; the statement of
#                           "The test ends" with none, with open ones, with a preserved one (never the commands after it)
#        final.sh role      the way with psql for role and database
. /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/data/h14-review2/lib.sh
alarm_start
statement() {
  try server exec postgres psql -U postgres -d yaarian -c "SELECT count(*) FILTER (WHERE preserved) AS preserved, count(*) FILTER (WHERE closed_at IS NULL) AS open FROM reports;"
}
part_reports() {
  note "the statement before any report"
  statement
  note "one person sends two urgent reports about the same other one"
  try people report a self_harm
  try people report a threats_or_violence
  try waiting
  statement
  note "the guide: 1, then the report's number; b, b, q. Twice, as 'one after the other' says"
  LINES_MAX=60 try people staff "$here/open-first.json"
  try waiting
  LINES_MAX=2 try people staff "$here/open-first.json"
  try waiting
  note "with m, which the screen offers and the guide does not name"
  LINES_MAX=45 try people staff "$here/open-more.json"
  try waiting
  bad_lines
  note "one preserved and closed; at the report: q does not leave, b does"
  LINES_MAX=90 try people staff "$here/preserve.json"
  statement
}
part_role() {
  note "role and database with psql"
  LINES_MAX=20 try node "$here/role.mjs"
}
"part_$1"
