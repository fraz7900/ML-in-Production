#!/usr/bin/env bash
set -eu
head=f2b570bf4bebfbc6ecba157ff534b19d5a3122c5
git show "$head:projects/yaarian/services/backend/src/rooms/media.ts" | sed -n '242,246p'
git show "$head:projects/yaarian/services/backend/src/consent/v3.ts" | sed -n '154,157p'
