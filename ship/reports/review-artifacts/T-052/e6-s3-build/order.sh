#!/usr/bin/env bash
set -euo pipefail
projects/yaarian/node_modules/.bin/tsx data/t052-s3/order.mts | tee data/t052-s3/order.log
