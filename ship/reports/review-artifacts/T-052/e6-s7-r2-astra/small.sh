source data/t052-s7r2-a/common.sh
review_group opener -t 'empties the opener' > ../../../../data/t052-s7r2-a/opener.log 2>&1
review_group bar -t 'erases nothing' > ../../../../data/t052-s7r2-a/bar.log 2>&1
review_group held -t 'finishes an account when' > ../../../../data/t052-s7r2-a/held.log 2>&1
review_group suspended -t 'finishes a suspended' > ../../../../data/t052-s7r2-a/suspended.log 2>&1
review_group live -t 'says late' > ../../../../data/t052-s7r2-a/live.log 2>&1
review_group code -t 'finishes an account beside' > ../../../../data/t052-s7r2-a/code.log 2>&1
