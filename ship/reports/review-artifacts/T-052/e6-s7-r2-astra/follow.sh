source data/t052-s7r2-a/common.sh
cfg=../../../../data/t052-s7r2-a/follow.config.mjs
export PLAN=receipt
review_test --config "$cfg" -t 'finishes a suspended' > ../../../../data/t052-s7r2-a/receipt.log 2>&1
export PLAN=seedHash
review_test --config "$cfg" -t 'seed 1 ' > ../../../../data/t052-s7r2-a/seedHash.log 2>&1
export PLAN=backing
review_test --config "$cfg" -t 'keeps sign_in_hash|starts at 672|keeps a barred|go-on|case 7:' > ../../../../data/t052-s7r2-a/backing.log 2>&1
