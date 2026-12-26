set -u
until grep -q '^   Duration' data/k3c1-astra2/suite.log
do
 sleep 3
done
bash data/k3c1-astra2/http.sh
status=$?
bash data/k3c1-astra2/mutations.sh
exit $((status + $?))
