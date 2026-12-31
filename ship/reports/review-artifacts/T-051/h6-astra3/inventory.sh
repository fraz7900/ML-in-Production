#!/bin/bash
set -eu
docker compose version
docker ps -a --format '{{.Names}} {{.Status}}'
docker network ls
docker image ls --format '{{.Repository}}:{{.Tag}} {{.ID}}'
