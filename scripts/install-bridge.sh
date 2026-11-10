#!/usr/bin/env bash
# Install the VoxelCraft AI bridge next to a Minecraft instance, where the mod looks for it:
#   <gameDir>/voxelcraft/bridge/{dist,skills,commands,.claude-plugin,.mcp.json,node_modules}
# Needs Node >= 20 and a logged-in Claude Code (`claude auth login`, subscription). No sudo.
# Usage: scripts/install-bridge.sh <gameDir>      e.g. ~/.minecraft  or  <server dir>
set -euo pipefail
GAME="${1:?usage: scripts/install-bridge.sh <minecraft game dir>}"
ROOT=$(cd "$(dirname "$0")/.." && pwd)
DEST="$GAME/voxelcraft/bridge"

cd "$ROOT"
[ -d node_modules ] || npm ci --no-audit --no-fund
npm run build

mkdir -p "$DEST"
rm -rf "$DEST/dist" "$DEST/skills" "$DEST/commands" "$DEST/.claude-plugin"
cp -r dist skills commands .claude-plugin .mcp.json "$DEST/"
PW=$(node -p "require('./node_modules/playwright-core/package.json').version")
cat > "$DEST/package.json" <<JSON
{ "name": "voxelcraft-bridge", "private": true, "type": "module", "dependencies": { "playwright-core": "$PW" } }
JSON
(cd "$DEST" && npm install --omit=dev --no-audit --no-fund --loglevel=error)
(cd "$DEST" && npx --yes playwright-core install chromium-headless-shell)

echo
node "$DEST/dist/cli.js" doctor || true
echo
echo "Installed to $DEST"
echo "If Node or claude are not on the game's PATH, set bridge.node / bridge.claude in config/voxelcraft-common.toml."
