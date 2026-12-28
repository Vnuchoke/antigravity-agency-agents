#!/usr/bin/env bash
set -euo pipefail

# Resolve symlinks so SCRIPT_DIR always points to the plugin directory.
SOURCE="${BASH_SOURCE[0]}"
while [[ -L "${SOURCE}" ]]; do
  DIR="$(cd -P "$(dirname "${SOURCE}")" && pwd)"
  TARGET="$(readlink "${SOURCE}")"
  if [[ "${TARGET}" != /* ]]; then
    SOURCE="${DIR}/${TARGET}"
  else
    SOURCE="${TARGET}"
  fi
done
SCRIPT_DIR="$(cd -P "$(dirname "${SOURCE}")" && pwd)"
SYNC_PY="${SCRIPT_DIR}/sync.py"

if [[ ! -f "${SYNC_PY}" ]]; then
  echo "Error: sync.py not found at ${SYNC_PY}" >&2
  exit 1
fi

export PYTHONUTF8=1
export PYTHONIOENCODING=utf-8
export PYTHONDONTWRITEBYTECODE=1

check_python() {
  "$@" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 11) else 2)' >/dev/null 2>&1
}

if command -v mise >/dev/null 2>&1; then
  if check_python mise exec -- python3; then
    exec mise exec -- python3 "${SYNC_PY}" "$@"
  fi
  if check_python mise exec -- python; then
    exec mise exec -- python "${SYNC_PY}" "$@"
  fi
  if check_python mise exec python -- python; then
    exec mise exec python -- python "${SYNC_PY}" "$@"
  fi
fi

for cmd in python3 python; do
  if command -v "${cmd}" >/dev/null 2>&1 && check_python "${cmd}"; then
    exec "${cmd}" "${SYNC_PY}" "$@"
  fi
done

echo "Error: Python 3.11+ was not found via mise, python3, or python." >&2
echo "Install Python 3.11+ and try again." >&2
exit 1
