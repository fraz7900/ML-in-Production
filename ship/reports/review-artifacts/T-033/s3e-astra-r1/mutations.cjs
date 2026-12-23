const base=require("./jest.cjs")
const name = process.env.OMIT
module.exports={...base,roots:["/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile"],testMatch:["**/__tests__/t033-s3e-*.test.ts"],moduleNameMapper:{...base.moduleNameMapper,...(name?{"^.*/viewmodel/safetyOutbox$":__dirname+"/"+name+".ts"}:{})}}
