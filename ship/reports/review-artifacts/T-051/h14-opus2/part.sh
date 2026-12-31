#!/usr/bin/env bash
# "A part is down" as it is now printed: first the look, then the start, the door as its own step. And the table's lines.
# Usage: part.sh server | door | redis      (each under about a minute; they share one set, so one after the other)
. /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/data/h14-review2/lib.sh
alarm_start
guide_look() { LINES_MAX=4 try server ps -a --format 'table {{.Service}}\t{{.Status}}'; LINES_MAX=5 try server logs --since 10m postgres redis backend; }
guide_start() { LINES_MAX=2 try server up -d --wait; }
door_state() { try door ps -a --format 'table {{.Service}}\t{{.Status}}'; try outside; }

part_server() {
  note "people"
  try people pair
  try people try door
  note "1. the server stopped, the door left open: urgent and erasing as the table says; then look, start"
  LINES_MAX=1 try server stop backend
  bad_lines
  try waiting
  try check
  try outside
  guide_look
  guide_start
  door_state
  bad_lines
}
part_door() {
  note "2. the door closed on purpose, and the server stopped: the blocks as printed leave the door closed"
  LINES_MAX=1 try door stop
  LINES_MAX=1 try server stop backend
  guide_look
  guide_start
  door_state
  bad_lines
  LINES_MAX=1 try door up -d
  sleep 2
  try outside
  note "3. the door's container killed, nobody closed it: the step of its own"
  docker kill "$P-door-door-1" >/dev/null
  sleep 2
  door_state
  LINES_MAX=1 try door up -d
  sleep 2
  try outside
}
part_redis() {
  note "4. Redis stopped: what a phone gets, and log not ok with its words"
  LINES_MAX=1 try server stop redis
  sleep 2
  try people try door all
  try readyz
  bad_lines
  log_words
  guide_look
  guide_start
  until_ready 30
  try people try door
  bad_lines
}
"part_$1"
