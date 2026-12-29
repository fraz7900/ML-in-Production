cd projects/yaarian/services/backend/src
sed -n '52,69p' profiles.ts
grep -n 'writer' consent/v3.ts
cat safety/erase/s7-worlds.test.ts | sed -n '174,199p'
grep -n -E 'ON|off|v3|PUT' safety/erase/f7-story.test.ts | tail -25
cat ../..//../tsconfig.base.json
git status --short
ls -l ../../../node_modules/.bin/{vitest,tsc}
