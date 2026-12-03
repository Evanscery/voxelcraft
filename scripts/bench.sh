#!/usr/bin/env bash
# 基准 v2：全新 agent 会话（AGENT=claude|agy…，见 src/agents）加载插件完成任务 → JUDGES 位（默认 2）全新会话的评委只看成品图（+ 地形融合指标）打分，取中位数 → 追加 bench/HISTORY.md
#   scripts/bench.sh <任务 id> [标签]        任务见 bench/tasks/
#   环境变量（请串行跑任务）：
#     流程固定两轮：初稿 → 自动评论 → 修正 → finish。CRITIQUE=0 关闭第 1 轮后的自动评论
#     JUDGES=n 评委人数（默认 2，严控成本）；MAXI=1|2|3 迭代上限（默认 2；3 = 两轮评审）；SKIP_BUILD=1 不重新构建 dist
#     AGENT：builder 的 harness（claude 默认 / agy = Google Antigravity CLI，跑 Gemini 等）；评论员默认跟 builder 同一 harness，可用 CRITIC_AGENT / CRITIC_MODEL 单独指定
#     JUDGE_AGENT：评委 harness（默认 claude，保持与历史可比）
#     MODEL / JUDGE_MODEL：builder / 评委模型（默认不传，用该 harness 的默认模型）；EFFORT：builder 的 --effort（low…max）
#   stdout 只有几行进度和最后一行 SCORE，完整数据在 <运行目录>/summary.json
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TASK=${1:?用法: bench.sh <任务 id> [标签]}
TAG=${2:-$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo dev)}
T="$ROOT/bench/tasks/$TASK"
[ -f "$T/task.json" ] || { echo "没有任务 $TASK"; exit 1; }
field() { node -e 'const t=require(process.argv[1]); const v=t[process.argv[2]]; console.log(v===undefined?"":v)' "$T/task.json" "$1"; }
NAME=$(field name); SITE=$(field site); MAXI=${MAXI:-2}
# 大任务可在 task.json 里放宽 builder 的时限与轮数（timeoutMin 默认 45，maxTurns 默认 60，wallMinutes 默认 30）
TMIN=$(field timeoutMin); TMIN=${TMIN:-45}; TURNS=$(field maxTurns); TURNS=${TURNS:-60}
# wallMinutes：服务端墙钟上限（默认 30），多轮评审的大任务需要放宽
WALL=$(field wallMinutes); WALL=${WALL:-30}
OUT="$ROOT/bench/runs/$(date +%Y%m%d-%H%M%S)-$TASK-$TAG"
mkdir -p "$OUT/work"
[ "${SKIP_BUILD:-0}" = 1 ] || node "$ROOT/scripts/build.mjs" > /dev/null

PROMPT="使用 voxel-build skill 完成下面的建筑需求。调用 voxel_start 时 name 用 \"$NAME\"，max_iterations 用 $MAXI${SITE:+，site 用 \"$SITE\"}。

$(cat "$T/prompt.md")"

AGENT=${AGENT:-claude}; JUDGE_AGENT=${JUDGE_AGENT:-claude}
printf '%s' "$PROMPT" > "$OUT/prompt.txt"
echo "▶ builder [$TASK · $AGENT${MODEL:+ $MODEL}] → $OUT"
# 统一入口：各 harness 的参数、插件加载、输出解析都在 src/agents；transcript 是原始 stream-json，session.json 是归一化的统计
node "$ROOT/dist/cli.js" agent builder --agent "$AGENT" --cwd "$OUT/work" --prompt-file "$OUT/prompt.txt" --plugin "$ROOT" \
    --max-turns "$TURNS" --timeout-min "$TMIN" ${MODEL:+--model "$MODEL"} ${EFFORT:+--effort "$EFFORT"} \
    --env VOXELCRAFT_RUNS="$OUT" --env VOXELCRAFT_CRITIQUE="${CRITIQUE:-1}" --env VOXELCRAFT_MAX_ITER="$MAXI" --env VOXELCRAFT_WALL_MINUTES="$WALL" \
    ${CRITIC_AGENT:+--env VOXELCRAFT_CRITIC_AGENT="$CRITIC_AGENT"} ${CRITIC_MODEL:+--env VOXELCRAFT_CRITIC_MODEL="$CRITIC_MODEL"} \
    --transcript "$OUT/transcript.jsonl" --stats "$OUT/session.json" 2> "$OUT/builder.err" \
  || echo "⚠ builder 退出码 $?"

RUN=$(ls -d "$OUT/$NAME"-* 2>/dev/null | head -1 || true)
if [ -z "$RUN" ] || [ ! -f "$RUN/final.jpg" ]; then
  echo "✗ 没有成品图（builder 未 finish），仍记录到 HISTORY"
else
  SHEET="$RUN/final-sheet.jpg"
  [ -f "$SHEET" ] || SHEET=$(ls -d "$RUN"/iter-* | grep -v fail | sort -V | tail -1)/sheet.jpg
  IMGS="$RUN/final.jpg、$RUN/final-nw.jpg"
  [ -f "$RUN/final-site.jpg" ] && IMGS="$IMGS、$RUN/final-site.jpg"
  IMGS="$IMGS、$SHEET"
  [ -f "$RUN/final-plan.jpg" ] && IMGS="$IMGS、$RUN/final-plan.jpg（分层平面剖切图，标房间名）"
  [ -f "$RUN/final-section.jpg" ] && IMGS="$IMGS、$RUN/final-section.jpg（沿长轴纵剖面）"
  [ -f "$RUN/final-interior.jpg" ] && IMGS="$IMGS、$RUN/final-interior.jpg（剖切透视，看室内陈设）"
  for d in "$RUN"/final-detail-*.jpg; do [ -f "$d" ] && IMGS="$IMGS、$d（局部特写）"; done
  METRICS=$(node -e 'try{const b=require(process.argv[1]);const s=b.analysis&&b.analysis.site;if(s){delete s.ops;console.log(JSON.stringify(s))}}catch{}' "$RUN/final-build.json")
  MECH=$(node -e 'try{const m=require(process.argv[1]);console.log(JSON.stringify({mass:m.mass,lift:m.lift,hydro:m.hydro,power:m.power,vmaxKmh:m.propulsion&&m.propulsion.vmaxKmh,balance:m.balance,control:m.control}))}catch{}' "$RUN/final-mech.json" 2>/dev/null)
  JUDGE="你是一位严格的建筑评审，熟悉东西方各类建筑和 Minecraft 建筑。目标建筑的需求如下：

$(cat "$T/prompt.md")

评分标准：
$(cat "$T/rubric.md")
${METRICS:+
地形融合自动指标（参考）：$METRICS}${MECH:+
机械自动分析（参考，1 格 = 1 m）：$MECH}

${SITE:+场地是给定的：不要评价或扣分于场地本身的属性（坡度缓急、高差大小、位置、地貌是否有戏剧性），只评价建筑如何利用并衔接这块地形。
}请用{{READ_TOOL}}查看这些图：$IMGS。先写优点与问题（定性评价是主要输出），再按标准打分；只评价图像，不需要看任何代码。"
  # 独立评委（各自全新会话、只读）并行打分，取中位数；{{READ_TOOL}} 由各 harness 换成它看图的工具名
  printf '%s' "$JUDGE" > "$OUT/judge-prompt.txt"
  for k in $(seq 1 "${JUDGES:-2}"); do
    node "$ROOT/dist/cli.js" agent judge --agent "$JUDGE_AGENT" --cwd "$RUN" --prompt-file "$OUT/judge-prompt.txt" ${JUDGE_MODEL:+--model "$JUDGE_MODEL"} \
        --max-turns 16 --timeout-min 12 --read-dir "$RUN" --text "$OUT/judge-$k.txt" --stats "$OUT/judge-$k.stats.json" 2> "$OUT/judge-$k.err" \
      || echo "⚠ judge $k 退出码 $?" &
  done
  wait
fi
node "$ROOT/scripts/bench-report.mjs" "$OUT" "$TAG" "$TASK"
