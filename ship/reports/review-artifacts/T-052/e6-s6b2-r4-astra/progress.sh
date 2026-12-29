#!/bin/bash
set -eu
if test -f data/t052-s6r4-a/probes.log; then grep -E "LOADED|✓|×|Error:|Tests  |Test Files" data/t052-s6r4-a/probes.log | head -65; else echo waiting; fi
