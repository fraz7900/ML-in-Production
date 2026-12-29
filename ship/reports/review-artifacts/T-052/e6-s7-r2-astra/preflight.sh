cd projects/yaarian/services/backend
for plan in opener suspended bar held live code old seeds seed worlds check f7
do
 PLAN="$plan" node -e 'import("../../../../data/t052-s7r2-a/review.config.mjs").then(x=>console.log(process.env.PLAN,x.default.test.projects.length))'
done
grep -n 's7\|exclude' src/email-confirmed-at.test.ts
cat ../../packages/shared/package.json | head -30
git status --short
