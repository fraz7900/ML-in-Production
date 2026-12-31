(($# == 1)) || exit 1
# `main` runs with nothing of the caller's shell (no proxy, no function, no name that means something here), in a process
# group of its own that `timeout` heads. This shell stays: when the job has ended, at its limit or on a TERM, it kills
# whatever of the group is left, so a helper that ignores TERM does not stay behind with the lock.
keep=("PATH=$PATH" "HOME=${HOME-}")
for name in ${!DOCKER_@}; do keep+=("$name=${!name}"); done
job="" term=""
trap 'term=1; [ -z "$job" ] || kill -TERM "$job"' TERM
env -i "${keep[@]}" timeout -k 1 42 bash "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-042-195-review-astra/data/h14-review2/look-main.sh" "$1" &
job=$!
[ -z "$term" ] || kill -TERM "$job"
wait "$job"
status=$?
if [ -n "$term" ]; then wait "$job"; status=$?; fi # the TERM ended the first wait early
kill -KILL -- "-$job"
exit "$status"
