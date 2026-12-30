#!/bin/bash
set -eu
cd data/h9a-astra3
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian_t051h9a_a3_test
node fixture.mjs drop > drop.log 2>&1
cat drop.log
