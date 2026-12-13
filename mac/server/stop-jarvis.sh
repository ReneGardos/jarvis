#!/usr/bin/env bash
# Pæn nedlukning: arbejderen får 60 s til at afslutte den aktuelle opgave (SIGTERM), databasen lukkes rent.
# Data slettes ALDRIG her (ingen "down -v").
source "$(dirname "$0")/common.sh"
jlog info stop "Stopper Jarvis"
compose stop -t 60
