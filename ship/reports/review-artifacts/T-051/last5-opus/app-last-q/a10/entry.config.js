const path = require("node:path");
const here=__dirname;
const root=path.resolve(here,"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian");
const app=path.join(root,"apps/mobile");
const preset=require(path.join(root,"node_modules/jest-expo/jest-preset.js"));
module.exports={...preset,rootDir:app,roots:[app,here],modulePaths:[path.join(app,"node_modules"),path.join(root,"node_modules")],setupFilesAfterEnv:[...(preset.setupFilesAfterEnv||[]),path.join(here,"wrap.js")],cacheDirectory:path.join(here,"cache","entry")};
