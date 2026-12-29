source data/t052-s7r2-a/common.sh
review_test src/safety/erase/s7-model.test.ts src/safety/erase/s7-cases.test.ts src/safety/erase/s7-worlds.test.ts src/email-confirmed-at.test.ts > ../../../../data/t052-s7r2-a/base.log 2>&1
review_group check -t 'mark matrix|ECONNRESET' > ../../../../data/t052-s7r2-a/check.log 2>&1
