#!/usr/bin/env bash
# Install the VoxelCraft AI bridge next to a Minecraft instance, where the mod looks for it:
#   <gameDir>/voxelcraft/bridge/{dist,skills,commands,.claude-plugin,.mcp.json,node_modules}
# Needs Node >= 20 and a logged-in harness: Claude Code (`claude auth login`, subscription) or Antigravity CLI (`agy`, set bridge.agent = "agy"). No sudo.
# Usage: scripts/install-bridge.sh <gameDir> [claude|agy]      e.g. ~/.minecraft  or  <server dir>; the 2nd arg only picks which login doctor checks
set -euo pipefail
GAME="${1:?usage: scripts/install-bridge.sh <minecraft game dir>}"
ROOT=$(cd "$(dirname "$0")/.." && pwd)
DEST="$GAME/voxelcraft/bridge"
AGENT="${2:-claude}"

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
node "$DEST/dist/cli.js" doctor --agent "$AGENT" || true
echo
echo "Installed to $DEST"
echo "If Node or the harness are not on the game's PATH, set bridge.node / bridge.agentPath in config/voxelcraft-common.toml."
