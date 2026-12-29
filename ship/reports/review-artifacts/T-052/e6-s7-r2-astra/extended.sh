source data/t052-s7r2-a/common.sh
review_group old > ../../../../data/t052-s7r2-a/old.log 2>&1
review_group f7 -t 'case 8: no pair' > ../../../../data/t052-s7r2-a/f7.log 2>&1
review_group seeds -t 'seed [0-9]' > ../../../../data/t052-s7r2-a/seeds.log 2>&1
review_group seed -t 'seed 1 ' > ../../../../data/t052-s7r2-a/seed.log 2>&1
review_group worlds > ../../../../data/t052-s7r2-a/worlds.log 2>&1
