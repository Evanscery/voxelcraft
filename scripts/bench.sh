#!/usr/bin/env bash
# 基准 v2：全新 claude -p 会话加载插件完成任务 → JUDGES 位（默认 2）全新会话的评委只看成品图（+ 地形融合指标）打分，取中位数 → 追加 bench/HISTORY.md
#   scripts/bench.sh <任务 id> [标签]        任务见 bench/tasks/（t1-kiyomizu-site / t2-pagoda-site / t3-kiyomizu-flat）
#   环境变量（默认按省额度配置；请串行跑任务）：
#     CRITIQUE=1 开启 voxel_critique（默认关，每次会另起一个 claude 会话）
#     JUDGES=n 评委人数（默认 2）；MAXI=n 覆盖迭代上限（默认 4）；SKIP_BUILD=1 不重新构建 dist
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TASK=${1:?用法: bench.sh <任务 id> [标签]}
TAG=${2:-$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo dev)}
T="$ROOT/bench/tasks/$TASK"
[ -f "$T/task.json" ] || { echo "没有任务 $TASK"; exit 1; }
field() { node -e 'const t=require(process.argv[1]); const v=t[process.argv[2]]; console.log(v===undefined?"":v)' "$T/task.json" "$1"; }
NAME=$(field name); SITE=$(field site); MAXI=${MAXI:-4}
OUT="$ROOT/bench/runs/$(date +%Y%m%d-%H%M%S)-$TASK-$TAG"
mkdir -p "$OUT/work"
[ "${SKIP_BUILD:-0}" = 1 ] || node "$ROOT/scripts/build.mjs"

PROMPT="使用 voxel-build skill 完成下面的建筑需求。调用 voxel_start 时 name 用 \"$NAME\"，max_iterations 用 ${MAXI:-6}${SITE:+，site 用 \"$SITE\"}。

$(cat "$T/prompt.md")"

echo "▶ builder [$TASK] → $OUT"
( cd "$OUT/work" && VOXELCRAFT_RUNS="$OUT" VOXELCRAFT_CRITIQUE="${CRITIQUE:-0}" timeout 60m claude -p "$PROMPT" --plugin-dir "$ROOT" --max-turns 100 \
    --dangerously-skip-permissions --output-format stream-json --verbose > "$OUT/transcript.jsonl" 2> "$OUT/builder.err" ) \
  || echo "⚠ builder 退出码 $?"

RUN=$(ls -d "$OUT/$NAME"-* 2>/dev/null | head -1 || true)
if [ -z "$RUN" ] || [ ! -f "$RUN/final.jpg" ]; then
  echo "✗ 没有成品图（builder 未 finish），仍记录到 HISTORY"
else
  SHEET=$(ls -d "$RUN"/iter-* | grep -v fail | sort -V | tail -1)/sheet.jpg
  IMGS="$RUN/final.jpg、$RUN/final-nw.jpg"
  [ -f "$RUN/final-site.jpg" ] && IMGS="$IMGS、$RUN/final-site.jpg"
  IMGS="$IMGS、$SHEET"
  METRICS=$(node -e 'try{const b=require(process.argv[1]);const s=b.analysis&&b.analysis.site;if(s){delete s.ops;console.log(JSON.stringify(s))}}catch{}' "$RUN/final-build.json")
  JUDGE="你是一位严格的建筑评审，熟悉日本古建筑和 Minecraft 建筑。目标建筑的需求如下：

$(cat "$T/prompt.md")

评分标准：
$(cat "$T/rubric.md")
${METRICS:+
地形融合自动指标（参考）：$METRICS}

请用 Read 工具查看这些图：$IMGS。然后按标准打分，只评价图像，不需要看任何代码。"
  # 独立评委（各自全新会话）并行打分，取中位数
  for k in $(seq 1 "${JUDGES:-2}"); do
    ( cd "$RUN" && timeout 12m claude -p "$JUDGE" --allowedTools Read --max-turns 10 --output-format json > "$OUT/judge-$k.json" 2> "$OUT/judge-$k.err" ) || echo "⚠ judge $k 退出码 $?" &
  done
  wait
fi
node "$ROOT/scripts/bench-report.mjs" "$OUT" "$TAG" "$TASK"
