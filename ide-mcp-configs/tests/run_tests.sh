#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ "${1:-}" == "--live" ]]; then
  export HOLOSOL_LIVE_TEST=1
fi

python3 "${SCRIPT_DIR}/test_ide_mcp_configs.py" -v
