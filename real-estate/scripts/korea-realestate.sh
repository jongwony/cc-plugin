#!/bin/bash
# Start the korea-realestate MCP server with the data.go.kr key taken from the
# environment or, on macOS, the login Keychain. The key reaches the server
# through its environment only; without one the server starts and its tools say so.
# --ignore-scripts keeps a package's install script from running beside the key.
set -u; set +x
if [[ -z "${DATA_GO_KR_SERVICE_KEY:-}" ]] && command -v security >/dev/null 2>&1; then
  DATA_GO_KR_SERVICE_KEY=$(security find-generic-password -s api-key/data-go-kr -w 2>/dev/null) || DATA_GO_KR_SERVICE_KEY=""
fi
export DATA_GO_KR_SERVICE_KEY="${DATA_GO_KR_SERVICE_KEY:-}"
exec npx -y --ignore-scripts korea-realestate-mcp@0.1.2 "$@"
