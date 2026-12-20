#!/bin/sh
# Reduced READ COMMITTED schedules on an ephemeral, networkless PostgreSQL 16.
# Run with sh. The assertions check observations, including design failures.
set -eu
docker run --rm -i --network none --user 70 --tmpfs /pg:rw,mode=1777 --entrypoint sh postgres:16.16-alpine -s <<'PG'
set -eu
export PGDATA=/pg/data PGHOST=/pg PGDATABASE=postgres
initdb -A trust >/dev/null
pg_ctl -l /pg/log -o "-c listen_addresses='' -k /pg" -w start >/dev/null
q(){ psql -XqAt -v ON_ERROR_STOP=1 -c "$1"; }
run(){ q "$1" >/dev/null; }
check(){ got=$(q "$2" | sed '/^$/d'); echo "$1=$got"; test "$got" = "$3"; }
barrier(){
 for i in $(seq 1 200); do
  if [ "$(q "select count(*) from pg_stat_activity where application_name='$1' and ($2)")" = 1 ]; then return; fi
  sleep .015
 done
 echo "missing barrier $1"; exit 1
}
mkfifo /pg/input
hold(){
 PGAPPNAME=held psql -XqAt -v ON_ERROR_STOP=1 </pg/input >/dev/null & hp=$!
 exec 3>/pg/input
 echo "begin; $1 select 42;" >&3
 barrier held "state='idle in transaction' and query='select 42;'"
}
release(){ echo "$1;" >&3; exec 3>&-; wait "$hp"; }
waiter(){ PGAPPNAME=other run "begin; $1 commit;" & wp=$!; barrier other 'cardinality(pg_blocking_pids(pid))>0'; }
short="begin; set local lock_timeout='150ms';"
timeout(){
 if psql -XqAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -c "$short $2 rollback" >/pg/out 2>/pg/error; then echo "$1 unexpectedly succeeded"; exit 1; fi
 grep -q 55P03 /pg/error || { cat /pg/error; exit 1; }
 echo "$1=55P03"
}
run "create table accounts(id int primary key,recv boolean default true);
insert into accounts(id) values(1),(2),(3);
create table friendship(id int primary key,removed bool default false,warmed bool default false,announced bool default false);
insert into friendship(id) values(1);
create table messages(sender int references accounts, fid int references friendship default 1);
create table consent(id int primary key references accounts); insert into consent values(2);
create table own(id int primary key); insert into own values(2),(3);
create table calls(id int primary key, state text); insert into calls values(1,'accepted');
create table call_refs(id int primary key); insert into call_refs values(1);
create table reports(id int references call_refs);
create table requests(id int primary key,pending bool); insert into requests values(1,true),(2,true);
create table sessions(id int); insert into sessions values(1);
create table inbox(id int); insert into inbox values(1);"
s(){ echo "select pg_advisory_xact_lock_shared($1,$2);"; }
x(){ echo "select pg_advisory_xact_lock($1,$2);"; }
a="$(s 0 2) $(s 0 3)"
p="$a $(s 2 3)"
m="$a $(x 2 3)"
third="$(s 0 1) $(s 0 2) $(x 1 2)"
v="$(s 0 1) $(s 0 3) $(s 1 3)"
c="select id from calls for update;"
r="$(x -2 3)"
# All tests assert observed outcomes, including counterexamples.
cs="$(s 2 -3)"
cx="$(x 2 -3)"
live="select id from calls where state in ('accepted','ringing') for share;"
off="$p $cs select id from own where id=2 for update; delete from consent where id=2; $live"
fu="select id from accounts where id in(2,3) order by id for update;"
run "create table blocks(id int primary key); create table pending(sender int references accounts);
alter table calls add column caller int references accounts; insert into consent values(3);
update requests set pending=false where id=1;"
# Main H2044 parked revoke after account locks, mint stopped before its probe.
hold "select id from consent where id=2 for update;"
waiter "$fu delete from consent where id=2;"
PGAPPNAME=fgmint run "begin; select * from accounts where id in(1,2) order by id for update; commit" & fp=$!
barrier fgmint "wait_event_type='Lock'"
timeout 'main 2044' "$fu"
release rollback; wait "$wp"; wait "$fp"
run "insert into consent values(2)"
# S0 block vs create, chat, POST. Then accept first vs block.
hold "$m insert into blocks values(1); update friendship set removed=true; update calls set state='ended';"
waiter "$m insert into pending select 3 where not exists(select from blocks);"
PGAPPNAME=chat run "begin; $p $fu insert into messages(sender) select 3 from friendship where not removed; commit" &
cpid=$!
barrier chat "wait_event_type='Lock'"
PGAPPNAME=post run "begin; $p $fu insert into calls select 2,'ringing',3 from friendship where not removed; commit" &
ppid=$!
barrier post "wait_event_type='Lock'"
release commit; wait "$wp"; wait "$cpid"; wait "$ppid"
check 161 "select (select count(*) from pending),(select count(*) from messages),count(*) from calls where state='ringing'" '0|0|0'
run "create table accepted(a int references accounts,b int references accounts); delete from blocks; insert into pending values(3)"
hold "$m select * from pending for update; delete from pending;"
waiter "$m delete from pending; update friendship set removed=true;"
echo "insert into accepted values(2,3);" >&3
release commit; wait "$wp"; echo 'accept FK and block completed'
run "update friendship set removed=false; delete from calls"
# 141 terminal accepted precheck. Account FU survives until S1.
hold "$p $fu select id from consent where id=2 for update;"
check retry "select pending from requests where id=1" f
timeout S0chat "$p $fu"
run "$short $p select * from messages; commit"; release rollback
hold "$off"
check retry "select pending from requests where id=1" f
run "$short $p select * from messages; commit"
# H2044 migrated F-G parked on a separate call row.
run "create table fg(id int primary key); insert into fg values(1)"
echo "select * from fg for update; select 44;" >&3
barrier held "query='select 44;'"
waiter "$(s 0 1) $(s 0 2) $(s 1 2) select * from fg for update;"
run "$short $p select * from own where id=3 for update; commit"
waiter2="insert into calls select 2,'ringing',3 where (select count(*)=2 from consent);"
# S2 only: POST lacks C X. OFF commits between grant decision and signature.
run "begin; $p $fu $waiter2 update calls set state='accepted'; commit"
PGAPPNAME=mint run "begin; $p $fu $c create temp table decision as select count(*)=2 ok from consent;
select pg_sleep(.55); copy (select ok and (select count(*)=1 from consent) from decision) to '/pg/issued'; commit" & mp=$!
barrier mint "wait_event='PgSleep'"
release commit; wait "$wp"; wait "$mp"; grep -qx t /pg/issued; echo 'S2 grant after OFF'
run "insert into consent values(2); delete from calls"
hold "$off"
waiter "$p $cx $waiter2"
release commit; wait "$wp"
check 'S3 absence' 'select count(*) from calls' 0
run "insert into consent values(2)"
hold "$p $cx $waiter2"
waiter "$off"
release commit; wait "$wp"
check creation "select state from calls" ringing
run "insert into consent values(2); update calls set state='accepted'"
hold "$p $cx $c update calls set state='ended'; insert into calls values(3,'ringing',2);"
waiter "$off"; release commit; wait "$wp"
check replacement "select state from calls where id=3" ringing
run "update calls set state='accepted' where id=3"
for path in mint joinS3 joinS4; do
 run "insert into consent values(2)"
 pre="$p"
 case "$path" in
 joinS3) pre="select * from inbox for update; $p $fu";;
 joinS4) pre="select * from inbox for update; $p";;
 esac
 hold "$pre $c select count(*) from consent;"
 waiter "$off"
 echo "$p select 43;" >&3
 barrier held "query='select 43;'"
 release commit; wait "$wp"
 check "$path" "select state,(select count(*)=2 from consent) from calls where id=3" 'accepted|f'
done
# Legacy OFF queues on P X. Re-acquire P while holding call FU.
hold "select * from inbox for update; $p $fu $c"
waiter "$m $cs $live"
echo "$p select 43;" >&3
barrier held "query='select 43;'"
release commit; wait "$wp"
# A live call survives V OFF. F now turns OFF. V can always hang up.
run "delete from consent; insert into consent values(2)"
run "$short $p $c rollback"
hold "$off"
check 150 "select state from calls where id=3" accepted
timeout '182 end' "$p $c"
# OQ4 two simultaneous shared holders, one exclusive waiter.
PGAPPNAME=reader run "begin; $p select pg_sleep(1); commit" & rp=$!
barrier reader "wait_event='PgSleep'"
waiter "$m"
check OQ4 "select cardinality(pg_blocking_pids(pid)) from pg_stat_activity where application_name='other'" 2
release rollback; wait "$rp"; wait "$wp"
# T-016 close after first end. Pause B after a live plain read.
check first "select state from calls where id=3" accepted
run "update calls set state='ended'"
hold "$c"
waiter "$p $c"
timeout '147 block behind B' "$m"
release commit; wait "$wp"
hold "$c"
waiter "$c"
run "$short $m commit"; release commit; wait "$wp"; echo 'terminal no-key control'
run "alter table requests add column expires timestamptz default now()-interval '1 day'"
hold "select * from requests where id=2 for update;"
check 148 "select pending and expires>now() from requests where id=2" f
release rollback
# W3 no-op OFF seq 2 takes nothing, then delayed seq 1.
run "alter table own add high int default 0; alter table own add gen int default 1;
alter table own add stamp int default 1; delete from consent where id=3"
check noop "select exists(select from consent where id=3)" f
check 181 "with won as (update own set high=1 where id=3 and high<1 returning id)
insert into consent select id from won returning id" 3
check fenced "update own set high=2 where id=3; update own set high=1 where id=3 and high<1 returning id" ''
# W3 at 1f06999: immutable gen, change-only stamp, per-side reply tuple.
run "create table notice(g int[], st int[]); insert into notice values(array[1,1],array[1,1]);
alter table own add seen int[] default array[1,1];
begin; $off update own set stamp=2 where id=2; commit;
begin; $p update own set stamp=3,seen=array[3,1] where id=2; insert into consent values(2); commit"
job(){ echo "begin; $r with snap as (select array_agg($1 order by id) val from own where (select count(*)=2 from consent))
 update notice set $2=val from snap where $2<>val returning (select array_agg(id) from own where seen<>val); commit;"; }
check '144 W3 gen recipients' "$(job gen g) $(job gen g)" ''
check 'change stamp control' "$(job stamp st) $(job stamp st)" '{3}'
check 'after commit before dispatch crash replay' "$(job stamp st)" ''
# Warm producer paused after commit. Rise may enqueue first.
run "create table events(n serial, kind text); delete from consent; update friendship set warmed=false"
PGAPPNAME=warm run "begin; $p update friendship set warmed=true; commit;
select pg_sleep(.8); insert into events(kind) values('warm')" & warm_pid=$!
barrier warm "wait_event='PgSleep'"
run "begin; $p insert into consent values(2); commit; begin; $p insert into consent values(3); commit;
begin; $r update notice set st=array[5,3] where (select warmed from friendship) and (select count(*)=2 from consent); commit;
insert into events(kind) select 'rise' from notice where st=array[5,3]"
wait "$warm_pid"
check 145 "select string_agg(kind,',' order by n) from events" 'rise,warm'
# Session vs transaction lifetime, same backend across rollback
hold "select pg_advisory_lock_shared(2,3); rollback; begin;"
timeout 'session leak' "$m"
release rollback
hold "$p rollback; begin;"
run "$short $m commit"; echo 'xact released'; release rollback
# Two waits inside one SQL statement, scaled remaining plus 2s to 2300ms, 300ms remaining.
run "create table budget(id int primary key); insert into budget values(1),(2)"
hold "select * from budget where id=1 for update;"
PGAPPNAME=second run "begin; select * from budget where id=2 for update; select pg_sleep(.42); commit" & bp=$!
barrier second "wait_event='PgSleep'"
PGAPPNAME=budget run "begin; set local lock_timeout='300ms'; set local statement_timeout='2300ms'; select * from budget order by id for update; commit" & sp=$!
barrier budget "wait_event_type='Lock'"
sleep .20; release rollback; wait "$sp"; wait "$bp"; echo 'two waits exceeded remainder'
# W3 confirmation alone changes generation. No actual new ON.
run "update own set gen=2 where id=3"
check 'confirm only recipients' "$(job gen g)" '{2,3}'
# Non-grant fast path overlapping a pending ON on another writer.
run "delete from consent where id=3"
hold "$p select * from own where id=3 for update; insert into consent values(3);"
check '181 OFF during ON sees' "select exists(select from consent where id=3)" f
release commit
check '181 concurrent ON survived' "select count(*) from consent" 2
# OQ4 real queue: two call mutators acquire P S, second queues for FU.
hold "$p $c"
waiter "$p $c select pg_sleep(.4);"
PGAPPNAME=block run "begin; $m commit" & bp=$!
barrier block "cardinality(pg_blocking_pids(pid))=2"
echo "commit;" >&3; exec 3>&-
barrier block "cardinality(pg_blocking_pids(pid))=1"
wait "$hp"; wait "$wp"; wait "$bp"; echo 'OQ4 sequential drain 2 then 1'
# 184 transitional S3 report pins accounts, FK waits for old call.
run "create table old_reports(call_id int references calls); update calls set state='accepted' where id=3"
hold "$p $cx select * from calls where id=3 for update;"
PGAPPNAME=report psql -XqAt -v VERBOSITY=verbose -v ON_ERROR_STOP=1 -c "begin; set local deadlock_timeout='150ms'; $p $fu insert into old_reports values(3); commit" >/dev/null 2>/pg/report & rp=$!
barrier report "wait_event_type='Lock'"
echo "update calls set state='ended' where id=3; insert into calls values(4,'ringing',2) on conflict do nothing;" >&3
if wait "$rp"; then exit 1; fi
grep -q 40P01 /pg/report; echo '184 S3 report 40P01'
release commit
# 185 max-duration call before maintenance.
run "alter table calls add column deadline timestamptz default now()-interval '1 second'; update calls set state='accepted' where id=4"
check 185 "select case when state='ringing' and deadline<=now() then 'expired' else state end,case when state='accepted' and deadline<=now() then 'ended' else state end from calls where id=4" 'accepted|ended'
# H147 repeated end sees live, then A ends and cleanRoom closes successfully.
# Model 350 ms elapsed since B began and 9.8 s of the allowed close.
check 'B sees' "select state from calls where id=4" accepted
run "update calls set state='ended' where id=4"
PGAPPNAME=close run "begin; select * from calls where id=4 for update; select pg_sleep(9.8); commit" & closepid=$!
barrier close "wait_event='PgSleep'"
if psql -XqAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -c "begin; set local lock_timeout='9650ms'; set local statement_timeout='11650ms'; $p select * from calls where id=4 for update; commit" >/dev/null 2>/pg/enderror; then exit 1; fi
grep -q 55P03 /pg/enderror; wait "$closepid"; echo '147 B times out before successful close'
# 107 idle also occurs before the first BEGIN. Use a traced COMMIT.
# 163 duplicate serialized jobs with change stamps, rollback then retry.
run "update notice set st=array[0,0]; update own set seen=array[3,1] where id=2"
PGAPPNAME=job1 run "begin; $r update notice set st=array[3,1]; select pg_sleep(.4); rollback" & jp=$!
barrier job1 "wait_event='PgSleep'"
check '163 rollback then two jobs' "$(job stamp st) $(job stamp st)" '{3}'
wait "$jp"
pg_ctl -w stop >/dev/null
PG

