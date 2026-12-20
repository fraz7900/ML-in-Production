#!/bin/sh
# Run with sh. Reduced PostgreSQL transactions, not an HTTP server.
set -eu
docker run --rm -i --network none --user 70 --tmpfs /pg:rw,mode=1777 --entrypoint sh postgres:16.16-alpine -s <<'SCRIPT'
set -eu
export PGDATA=/pg/data PGHOST=/pg PGDATABASE=postgres
initdb -A trust >/dev/null
pg_ctl -l /pg/log -o "-c listen_addresses='' -k /pg" -w start >/dev/null
sql() { psql -XqAt -v ON_ERROR_STOP=1 -c "$1"; }
barrier() {
  for n in $(seq 1 150); do
    [ "$(sql "select count(*) from pg_stat_activity where application_name='$1' and wait_event='$2'")" = 1 ] && return
    sleep .02
  done
  echo "missing barrier $1" >&2
  exit 1
}
sql "create table accounts(id int primary key, receive_calls boolean default true);
insert into accounts(id) values(1),(2),(3);
create table consents(id int primary key references accounts);
insert into consents values(2);
create table calls(id int primary key, issued boolean default false);
insert into calls(id) values(1);
create table reports(call_id int references calls);
create table requests(id int primary key,pending boolean);
create unique index pending_pair on requests ((1)) where pending;
insert into requests values(1,true);
create table friendships(id int primary key);"
pair="select id from accounts where id in (2,3) order by id for key share;"
# X=1, F=2, V=3. X blocks F (same committed result both times).
# V reads the unrelated V-X friendship. V is OFF on both.
for mode in idle revoke; do
  if [ "$mode" = revoke ]; then
    PGAPPNAME=peer sql "begin; $pair delete from consents where id=2; select pg_sleep(1.35); commit" >/dev/null &
    barrier peer PgSleep
  fi
  PGAPPNAME=safety sql "begin; select id from accounts where id in(1,2) order by id for update; commit" >/dev/null &
  safety=$!
  if [ "$mode" = revoke ]; then barrier safety transactionid; else wait "$safety"; fi
  echo "101 $mode viewer KS (expect same success)"
  sql "begin; set local lock_timeout='1s'; select id from accounts where id in(1,3) order by id for key share; commit" || echo 'viewer timed out'
  wait
done
# Never both true in committed state. Capture the target tuple like lockActiveFriendship.
PGAPPNAME=ring sql "begin; $pair create temp table target as select receive_calls from accounts where id=2;
select pg_sleep(.6); select '102 ring eligible='||(receive_calls and (select count(*) from consents)=2) from target; commit" &
barrier ring PgSleep
sql "update accounts set receive_calls=false where id=2"
sql "begin; $pair insert into consents values(2),(3); commit" >/dev/null
wait
# Model the successful RPC gap between eligibility and signing.
PGAPPNAME=mint sql "begin; $pair select id from calls for update; select count(*)=2 from consents;
select pg_sleep(.7); update calls set issued=true; commit" >/dev/null &
barrier mint PgSleep
sql "begin; $pair delete from consents where id=2; commit" >/dev/null
sql "select '102 revoke committed, issued='||issued from calls"
wait
sql "select '102 after probe, issued='||issued from calls"
# A sender passes the absence check before the other side accepts.
PGAPPNAME=sender sql "begin; $pair select count(*) from friendships; select pg_sleep(.6); insert into requests values(2,true) on conflict do nothing; commit" >/dev/null &
barrier sender PgSleep
sql "begin; $pair update requests set pending=false where id=1; insert into friendships values(1); commit" >/dev/null
wait
sql "select '103 pending while friends='||exists(select from requests, friendships where pending)"
# The lock inventory must include the report FK. Also test the proposed DELETE fixture.
PGAPPNAME=cleanup sql "begin; select id from calls for update; select pg_sleep(.8); commit" >/dev/null &
PGAPPNAME=fixture sql "begin; insert into consents values(2); select pg_sleep(.8); rollback" >/dev/null &
barrier cleanup PgSleep
barrier fixture PgSleep
sql "begin; set local lock_timeout='150ms'; insert into reports values(1); commit" || echo '104 report FK waited'
sql "begin; set local lock_timeout='150ms'; with d as (delete from consents where id=2 returning *) select '106 revoke did not wait, rows='||count(*) from d; commit"
wait
pg_ctl -w stop >/dev/null
SCRIPT
