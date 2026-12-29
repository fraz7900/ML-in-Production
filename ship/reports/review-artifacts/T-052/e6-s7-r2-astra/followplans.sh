cd data/t052-s7r2-a
python3 -c 'from pathlib import Path
s=Path("review.config.mjs").read_text()
s=s.replace("const groups={","const groups={\n  receipt:\"hash hashLate\",seedHash:\"hash\", backing:\"hashLate profileLate savedBar goBack\",")
s=s.replace("const hold={","const hold={hashLate:[\"../..//auth/small-clean\"], profileLate:[\"profile-step\"],savedBar:[\"profile-step\"],goBack:[\"f6b\",\"f7-clock\"],")
s=s.replace("\"seed\",\"seeds\"","\"seedHash\",\"seed\",\"seeds\"").replace("[\"old\",\"f7\"]","[\"backing\",\"old\",\"f7\"]").replace("k===\"friend-request-end\"","k.includes(\"small-clean\")?\"src/auth/small-clean.test.ts\":k===\"friend-request-end\"")
Path("follow.config.mjs").write_text(s)'
cd ../../projects/yaarian/services/backend
for plan in receipt seedHash backing
do
 PLAN="$plan" node -e 'import("../../../../data/t052-s7r2-a/follow.config.mjs").then(x=>console.log(process.env.PLAN,x.default.test.projects.map(p=>p.test.include)))'
done
