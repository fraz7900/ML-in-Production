#!/bin/sh
# Reduced lock plans, PostgreSQL 16.16. All database state lives in container memory.
set -eu
docker run --rm -i --network none --user 70 --tmpfs /pg:rw,mode=1777 --entrypoint sh postgres:16.16-alpine -s <<'SQLTEST'
set -eu
export PGDATA=/pg/data PGHOST=/pg PGDATABASE=postgres
initdb -A trust >/dev/null
pg_ctl -l /pg/log -o "-c listen_addresses='' -k /pg" -w start >/dev/null
sql() { psql -XqAt -v ON_ERROR_STOP=1 -c "$1"; }
barrier() {
  for i in $(seq 1 150); do
    if [ "$(sql "select count(*) from pg_stat_activity where application_name='$1' and ($2)")" = 1 ]; then return; fi
    sleep .02
  done
  echo "missing barrier $1"; exit 1
}
sql "create table accounts(id int primary key, setting int default 0);
insert into accounts(id) values(1),(2),(3);
create table calls(id int primary key); insert into calls values(1);
create table inbox(id int primary key); insert into inbox values(1);
create table sessions(id int primary key); insert into sessions values(1);
create table reports(call_id int references calls);
create table consents(id int primary key); insert into consents values(2);
create table friend_requests(id int primary key, sender int, recipient int, status text, expires_at timestamptz);
create index friend_requests_expiry on friend_requests(expires_at) where status='pending';
create unique index pending_request_pair on friend_requests(least(sender,recipient),greatest(sender,recipient)) where status='pending';
insert into friend_requests values(1,1,3,'pending','2021-01-01'),(2,1,2,'pending','2020-01-01');"
pair="select id from accounts where id in (2,3) order by id for key share;"
block="select id from accounts where id in (1,2) order by id for update;"
viewer="select id from accounts where id in (1,3) order by id for key share;"
callrow="select id from calls for update;"
# Hold at a precise transaction boundary until the probe has completed.
mkfifo /pg/control
for kind in idle revoke echo ring cleanup_get cleanup_join cleanup_report; do
  case "$kind" in
    idle) first="select 1;";;
    revoke) first="$pair delete from consents where id=2;";;
    echo) first="select id from sessions for share; $pair";;
    ring) first="select id from sessions for share; $pair $callrow";;
    cleanup*) first="$callrow";;
  esac
  PGAPPNAME=held psql -XqAt -v ON_ERROR_STOP=1 </pg/control >/dev/null & held=$!
  exec 3>/pg/control
  echo "begin; $first select 42;" >&3
  barrier held "state='idle in transaction' and query='select 42;'"
  case "$kind" in
    cleanup_get) bridge="$pair $callrow";;
    cleanup_join) bridge="select id from inbox for update; $pair $callrow";;
    cleanup_report) bridge="$pair insert into reports values(1);";;
    *) bridge="";;
  esac
  if [ -n "$bridge" ]; then
    PGAPPNAME=bridge sql "begin; $bridge commit" >/dev/null & middle=$!
    barrier bridge "wait_event_type='Lock'"
  fi
  sql "begin; set local lock_timeout='250ms'; $viewer update accounts set setting=setting+1 where id=1; rollback" >/dev/null
  PGAPPNAME=safety sql "begin; $block commit" >/dev/null & safety=$!
  if [ "$kind" = idle ]; then wait "$safety"; else barrier safety "wait_event_type='Lock'"; fi
  # Catch only SQLSTATE 55P03. The shorter cap just keeps the test quick.
  result=$(sql "begin; set local lock_timeout='250ms'; do \$\$ begin
    perform id from accounts where id in(1,3) order by id for key share;
    exception when lock_not_available then perform set_config('test.waited','yes',true); end \$\$;
    select coalesce(current_setting('test.waited',true),'no'); rollback")
  echo "$kind viewer timeout through safety=$result"
  echo 'rollback;' >&3
  exec 3>&-
  wait "$held"
  if [ -n "$bridge" ]; then wait "$middle"; fi
  if [ "$kind" = idle ]; then test "$result" = no; else wait "$safety"; test "$result" = yes; fi
done
# Force two legal plans for friends.ts:89. Pause the sweep after it locks the first tuple.
sql "create function pause_sweep() returns trigger language plpgsql as \$\$
begin
 if current_setting('application_name')='sweep' and old.id=1 then perform pg_advisory_xact_lock(123); end if;
 return new;
end \$\$;
create trigger wait_here before update on friend_requests for each row execute function pause_sweep();"
PGAPPNAME=latch psql -XqAt -v ON_ERROR_STOP=1 </pg/control >/dev/null & held=$!
exec 3>/pg/control
echo "begin; select pg_advisory_xact_lock(123);" >&3
barrier latch "state='idle in transaction' and query like 'select pg_advisory%'"
expire="update friend_requests set status='expired' where status='pending' and expires_at<=clock_timestamp()"
PGAPPNAME=sweep psql -XqAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -c "begin; set local enable_indexscan=off; set local enable_bitmapscan=off; set local deadlock_timeout='100ms'; $expire returning *; rollback" & sweep=$!
barrier sweep "wait_event='advisory'"
PGAPPNAME=list sql "begin; set local enable_seqscan=off; set local enable_bitmapscan=off; set local deadlock_timeout='4s'; $expire and (sender=1 or recipient=1) returning *; rollback" >/dev/null & other=$!
barrier list "wait_event='transactionid'"
echo 'rollback;' >&3
exec 3>&-
wait "$held"
if wait "$sweep"; then echo 'expected expiry deadlock missing'; exit 1; fi
wait "$other"
pg_ctl -w stop >/dev/null
SQLTEST
