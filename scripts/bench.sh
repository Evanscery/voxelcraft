#!/usr/bin/env bash
# 清水寺基准：全新 claude -p 会话加载插件完成构建 → 另一个全新会话只看成品图打分 → 追加 bench/HISTORY.md
#   scripts/bench.sh [标签]
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TAG=${1:-$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo dev)}
OUT="$ROOT/bench/runs/$(date +%Y%m%d-%H%M%S)-$TAG"
mkdir -p "$OUT/work"
node "$ROOT/scripts/build.mjs"

PROMPT="使用 voxel-build skill 完成下面的建筑需求。调用 voxel_start 时 name 用 \"kiyomizu\"，max_iterations 用 6。

$(cat "$ROOT/bench/kiyomizu.prompt.md")"

echo "▶ builder → $OUT"
( cd "$OUT/work" && VOXELCRAFT_RUNS="$OUT" timeout 50m claude -p "$PROMPT" --plugin-dir "$ROOT" --max-turns 80 \
    --dangerously-skip-permissions --output-format stream-json --verbose > "$OUT/transcript.jsonl" 2> "$OUT/builder.err" ) \
  || echo "⚠ builder 退出码 $?"

RUN=$(ls -d "$OUT"/kiyomizu-* 2>/dev/null | head -1 || true)
if [ -z "$RUN" ] || [ ! -f "$RUN/final.jpg" ]; then
  echo "✗ 没有成品图（builder 未 finish），仍记录到 HISTORY"
else
  SHEET=$(ls -d "$RUN"/iter-* | sort -V | tail -1)/sheet.jpg
  JUDGE="你是一位严格的建筑评审，熟悉京都清水寺和 Minecraft 建筑。目标建筑的需求如下：

$(cat "$ROOT/bench/kiyomizu.prompt.md")

评分标准：
$(cat "$ROOT/bench/rubric.md")

请用 Read 工具查看这三张图：$RUN/final.jpg、$RUN/final-nw.jpg、$SHEET。然后按标准打分，只评价图像，不需要看任何代码。"
  # 两位独立评委（各自全新会话）取平均，降低单次打分的噪声
  for k in 1 2; do
    echo "▶ judge $k"
    ( cd "$RUN" && timeout 10m claude -p "$JUDGE" --allowedTools Read --max-turns 8 --output-format json > "$OUT/judge-$k.json" 2> "$OUT/judge-$k.err" ) || echo "⚠ judge $k 退出码 $?"
  done
fi
node "$ROOT/scripts/bench-report.mjs" "$OUT" "$TAG"
