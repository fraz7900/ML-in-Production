// Lets the sources of the base commit in old/ find the packages of the worktree (node --import).
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

const home = pathToFileURL("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend/src/safety/erase/main.ts").href;
registerHooks({
  resolve(source, context, next) {
    const mine = context.parentURL?.includes("/t052-s6b2a-o/old/") && !/^(\.|\/|node:|file:)/.test(source);
    return next(source, mine ? { ...context, parentURL: home } : context);
  },
});
