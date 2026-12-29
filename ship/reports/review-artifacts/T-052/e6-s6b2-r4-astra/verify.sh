#!/bin/bash
set -eu
node --check data/t052-s6r4-a/probes.mjs
git rev-parse HEAD
date -u
