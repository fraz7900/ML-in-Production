#!/bin/bash
# One test run after another, one worker each. From projects/yaarian.
R=../../data/j3e-o/run.mjs
node $R probe given
FAULT=waitLeftOut LABEL=waitLeftOut node $R probe given
node $R suite events src/delivery.test.ts src/pool-isolation.test.ts src/lost-connection.test.ts src/client-version.test.ts src/calls-must-end-app.test.ts src/occupancy-start.test.ts src/admission.test.ts src/app.test.ts src/build.test.ts src/auth/session-routes.test.ts src/auth/suspended.test.ts src/auth/session-deadline.test.ts src/auth/close-account.test.ts
node $R suite locks src/lock-sites src/pair-lock.test.ts
node $R suite upgrade src/upgrade.test.ts
UPGRADE=1 node $R faults setNeverEmptied noTimer limit20 defaultIs5s optionIgnored
echo ALLDONE
