#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
"$(dirname "$0")/stop-jarvis.sh"
"$(dirname "$0")/start-jarvis.sh"
