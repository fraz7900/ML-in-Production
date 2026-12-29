git grep -n 'guard_test' -- projects/yaarian/services/backend | head -18
git diff --check 30e92209 HEAD
git status --short
date -u
