#!/bin/bash
set -eu
node --input-type=module -e '
import config from "./data/t052-s6r4-a/probes.mjs"
import {execFileSync} from "node:child_process"
for (const project of config.test.projects) {
 for (const file of ["report.ts","report.test.ts"]) {
  const path="projects/yaarian/services/backend/src/safety/erase/"+file
  const src=execFileSync("git",["show","30e92209deaf946618467f1f2de5459d41da76e3:"+path],{encoding:"utf8"})
  const out=project.plugins[0].transform(src,path)
  if(out)console.log(project.test.name,file,out.length,out.match(/it\.only\(/g)?.length)
 }
}'
