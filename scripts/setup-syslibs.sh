#!/usr/bin/env bash
# 免 sudo 安装无头 Chromium 缺失的系统库：apt-get download + dpkg -x 解包到用户目录。
# 若系统已装齐（例如执行过 sudo npx playwright install-deps chromium），脚本会直接退出。
set -euo pipefail
DEST="${VOXELCRAFT_SYSLIBS:-$HOME/.local/share/voxelcraft/syslibs}"
EXE=$(find "$HOME/.cache/ms-playwright" -name chrome-headless-shell -type f 2>/dev/null | head -1)
[ -n "$EXE" ] || { echo "先运行: npx playwright-core install chromium-headless-shell" >&2; exit 1; }

missing() { LD_LIBRARY_PATH="$DEST/lib" ldd "$EXE" | awk '/not found/{print $1}'; }
[ -z "$(missing)" ] && { echo "✓ 系统库齐全"; exit 0; }

PKGS=(libatk1.0-0t64 libatk-bridge2.0-0t64 libxcomposite1 libxdamage1 libxfixes3 libxrandr2
      libgbm1 libasound2t64 libatspi2.0-0t64 libwayland-server0 libxi6 libxrender1)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
( cd "$tmp" && apt-get download "${PKGS[@]}" >/dev/null )
mkdir -p "$DEST/root" "$DEST/lib"
for d in "$tmp"/*.deb; do dpkg -x "$d" "$DEST/root"; done
find "$DEST/root" -name '*.so*' \( -type f -o -type l \) -exec cp -a {} "$DEST/lib/" \;

if [ -n "$(missing)" ]; then echo "仍缺: $(missing | tr '\n' ' ')" >&2; exit 1; fi
echo "✓ 已安装到 $DEST/lib"
