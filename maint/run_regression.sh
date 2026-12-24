#!/bin/sh
# 原有四組測試；任何一組失敗就失敗。test_ai 用假的中繼站，不會呼叫 AI。
set -e
cd "$(dirname "$0")/.."
PY=.venv/bin/python
out=$(mktemp -d)
mkdir -p "$out/builder" "$out/ai"
$PY maint/test_builder.py . "$out/builder"
$PY maint/test_engine.py .
$PY maint/test_ai.py . "$out/ai"
node maint/test_gateway.js
