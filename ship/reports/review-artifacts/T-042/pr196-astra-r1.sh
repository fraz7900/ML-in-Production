#!/usr/bin/env bash
# Run from worktree root after build:shared. Modes ended, frame and unicode.
set -eu
d=$(mktemp -d "$PWD/data/pr196.XXXXXXXX")
cd projects/yaarian/apps/mobile
mkdir "$d/__tests__"
ln -s "$PWD/src" "$d/src"
ln -s "$PWD/test-support" "$d/test-support"
ln -s "$PWD/../../node_modules" "$d/node_modules"
runner=../../node_modules/.bin/jest
src=__tests__/unknownFields.test.ts
copy="$d/__tests__/extended.test.ts"
case "$1" in
ended)
  cp "$src" "$copy"
  cat >> "$copy" <<'TEST'
it('review196 ended call cannot have either boolean marker',async()=>{
 for(const acceptedByThisSession of [true,false]){
 const sent=everywhere({...makeCall({state:"ended"}),acceptedByThisSession});
 await expect(callApi(clientFor(sent)).act(CALL_ID,"end")).rejects.toMatchObject({code:"invalid_response"});
 }
});
TEST
  sed '/const parsed = schema.safeParse/i\  if ((raw as any)?.state==="ended") delete (raw as any).acceptedByThisSession;' src/serverData.ts > "$d/mutant.ts" ;;
frame)
  sed 's/const frame = { v: 1, eventId: EVENT_ID, type: "chat.message", message: largest };/const frame = { v: 1, eventId: "evt_"+longId, type: "chat.message", message: largest }; console.log(fullyEscaped({...frame,eventId:EVENT_ID}).length,fullyEscaped(frame).length);/;s/still reads the largest/review196 still reads the largest/' "$src" > "$copy"
  sed 's/64 \* 1024/8192/' src/serverData.ts > "$d/mutant.ts" ;;
unicode)
  sed '/it("still reads the largest/i\  it("review196 faithful escaping",()=>{expect(JSON.parse(fullyEscaped({text:"😀"}))).toStrictEqual({text:"😀"});});' "$src" > "$copy" ;;
*) exit 2 ;;
esac
extra=(--runInBand --roots "$PWD" "$d" --runTestsByPath "$copy" -t review196)
"$runner" "${extra[@]}"
map="--moduleNameMapper={\"/serverData$\":\"$d/mutant.ts\"}"
"$runner" --runInBand "$map" --runTestsByPath __tests__/{callApi,consentContract,unknownFields}.test.ts
"$runner" "$map" "${extra[@]}"
