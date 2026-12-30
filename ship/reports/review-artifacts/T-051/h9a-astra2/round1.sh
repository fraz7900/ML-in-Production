#!/bin/bash
set -eu
git show e024fd074995191d11d28ede23cf8bb7515c8a8f:projects/yaarian/services/backend/src/staff/waiting.ts > data/h9a-astra2/src/staff/round1.ts
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian_t051h9a_a2_test
cd projects/yaarian/services/backend
node ../../../../data/h9a-astra2/database.mjs round1 > ../../../../data/h9a-astra2/round1-db.log
python3 ../../../../data/h9a-astra2/slow.py > ../../../../data/h9a-astra2/slow.log
