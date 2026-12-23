#!/usr/bin/env bash
set -u
mkdir -p data
log=$(mktemp -d data/pr187-names-XXXXXX)
mkdir "$log/migrations"
(
 cd "$log"
 touch migrations/001_first.sql migrations/001_other.sql migrations/.hidden migrations/025_v2.sql
 ls -A migrations | grep -vE '^[0-9]{3}_[a-z_]+\.sql$'
 ls migrations | cut -c1-3 | uniq -d
 mkdir newline; cd newline; mkdir migrations
 touch $'migrations/001_first.sql\n002_second.sql' migrations/002_duplicate.sql
 ls -A migrations | grep -vE '^[0-9]{3}_[a-z_]+\.sql$'
 echo "newline grep=$?"
 ls migrations | cut -c1-3 | uniq -d
) | tee "$log/readme"
