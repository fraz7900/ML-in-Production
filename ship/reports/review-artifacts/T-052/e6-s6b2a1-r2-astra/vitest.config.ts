const top = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra";
export default {
 root: top + "/data/t052-s6b2a1r2-a",
 resolve:{alias:{"@erase":top+"/projects/yaarian/services/backend/src/safety/erase"}},
 test:{globals:true,silent:false,include:["*.check.ts"],testTimeout:1500000,hookTimeout:60000}
};
