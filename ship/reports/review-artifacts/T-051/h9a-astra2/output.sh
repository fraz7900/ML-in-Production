#!/bin/bash
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian_t051h9a_a2_test
cd projects/yaarian/services/backend
python3 ../../../../data/h9a-astra2/output.py short > ../../../../data/h9a-astra2/short.log 2>&1
python3 ../../../../data/h9a-astra2/output.py late > ../../../../data/h9a-astra2/late.log 2>&1
python3 ../../../../data/h9a-astra2/output.py stuck > ../../../../data/h9a-astra2/stuck.log 2>&1
python3 ../../../../data/h9a-astra2/modules.py > ../../../../data/h9a-astra2/modules.log 2>&1
