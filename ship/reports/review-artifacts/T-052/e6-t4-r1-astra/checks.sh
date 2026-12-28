source data/t052-t4-a/env.sh
bash ../../../../data/t052-t4-a/probe-run.sh > ../../../../data/t052-t4-a/probe2.log 2>&1
CHECK_COPY=1 bash ../../../../data/t052-t4-a/probe-run.sh -t 'retained friend call' > ../../../../data/t052-t4-a/copy.log 2>&1 || grep -F AssertionError ../../../../data/t052-t4-a/copy.log
../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 src/staff/ src/safety/ src/lock-sites -t '^(?!.*lives through the loss of an idle connection)' > ../../../../data/t052-t4-a/groups.log 2>&1
