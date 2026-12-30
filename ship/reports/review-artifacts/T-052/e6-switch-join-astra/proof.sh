set -euo pipefail
git show -s --format='%H %T %P' HEAD
git merge-base --is-ancestor 45f8d5cd09038dd8a148e9f3f402ddc6dbf783b3 HEAD^1
git merge-base --is-ancestor 7f1b906194012d1873944ff05f37270638202ff1 HEAD^1
git log --format='%H %s' HEAD^2..HEAD^1
git diff --stat HEAD^2 HEAD
git merge-tree --write-tree 3674449a0e32747914c418ca357ed958632c32a8 8e827bb4c9256972dcf532fe0de775dd1fecb7b6
git show --remerge-diff --format= HEAD | wc -c
cd /home/fraz79/projects/paseo-trial-repo
shipctl review ls T-052 | grep -E '3674449|45f8d5c|7f1b906'
