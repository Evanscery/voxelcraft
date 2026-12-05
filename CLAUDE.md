# voxelcraft

Voxel building generator (any style: East Asian, Western, fantasy, generic). A builder agent writes a JS script in a small DSL; an MCP server runs it in a sandbox, analyzes and renders the result; fixed two rounds (draft → automatic critique → refine) then `voxel_finish`.

## Layout
- `src/dsl` - DSL: `builder.ts` core, `index.ts` primitives, `style.ts` style presets, `shape.ts`/`forms.ts` polygon footprints + walls, `roof.ts`/`profile.ts` roofs, `facade.ts`, `hall.ts` (hall, stilts), `western.ts` (arch/window/buttress/tower/dome/ship…), `water.ts` (pool/stream/moat/fountain/well/pier/boat), `interior.ts`, `sitescan.ts`. Must stay free of node built-ins (guard test).
- `src/core/game.ts` game catalog (voxelcraft-catalog@1, exported by the mod at each scan: modded blocks, Sable masses, levitite lift) → modded ids allowed in the DSL; `src/mech/aero.ts` Create Aeronautics adapter (real masses, levitite / hot-air / propeller rules, assembly), auto for airships when the catalog has it. Tests: `test/aero.test.ts` (fixture catalog).
- `src/scan` (scan@1 format + importers), `src/blueprint` (format registry: litematic / schem / structure nbt / Structurize). Docs: `docs/scan-format.md`, `docs/mod-bridge.md`.
- `src/server.ts` - MCP server (voxel_start / build / render / finish / materials / palette). The critique runs automatically after build 1.
- `src/analyze` - checks (floating, pillars, symmetry, interior reachability, fluid leaks), site metrics. `src/render` - headless three.js.
- `skills/voxel-build/*.md` - the docs the builder learns the DSL from. **Any new or changed DSL op must be documented there**, or the builder will never use it.
- `bench/tasks/<id>/` (task.json, prompt.md, rubric.md), `bench/sites/`, `bench/HISTORY.md`, `bench/runs/`.
- `src/agents/` - agent harness registry (`claude` = Claude Code, `agy` = Google Antigravity CLI / Gemini): builder, critic and judges all start sessions through it; a new harness is one file + one entry in `RUNTIMES` (see `docs/agents.md`). Tests: `test/agents.test.ts` (fake executables, no LLM).
- `src/bridge/` - `voxelcraft serve`: localhost HTTP job queue that runs the selected harness for the mod. Tests: `test/bridge.test.ts` (fake claude).
- `mod/` - NeoForge 1.21.1 mod (`voxelcraft.mod`): `scan/` scan@1 writer, `bridge/BridgeManager`, `design/` jobs, `blueprint/` store + placement + swap, `build/` order + `BuildPlan` (clear area, paired halves), item costs, instant place/undo, `block/` builder machine (off until Start, material check, auto speed), `item/` wand + blueprint, `net/` payloads + `ServerNet` (handlers take a `ServerPlayer`, testable), `client/` ghost renderer, tools, `VoxelScreen` (the one hub opened from wand and blueprint) + builder screen, `gametest/` (`FlowGameTests` = the full player journey against a fake bridge via `BridgeManager.useForTest`). Docs: `docs/mod-bridge.md`, `docs/mod-guide.md`. Textures from `mod/scripts/gen_textures.py`.

## Commands
- `npm test` - vitest unit tests. `npm run build` - bundle to `dist/`.
- `node dist/cli.js build script.js outDir`; `node dist/cli.js render model.json out.jpg [sheet|single|beauty] [view]` (env FOCUS, CLIP, YAW, PITCH).
- Game catalog diagnosis: `node dist/cli.js catalog <gameDir>/voxelcraft/catalog.json` (mods, Sable masses, levitite, Aeronautics role mapping, unclassified blocks). Handoff for the on-PC agent: `docs/handoff.md`.
- Release jar: `release/voxelcraft-0.1.0.jar` is committed with the source; rebuild and recopy it when Java changes.
- Site script without MCP: `VC_SITE=$PWD/bench/sites/mountain-1.scan.json.gz node dist/child.js script.js outDir`.
- Mod (from `mod/`, 3.8 GB host: always memory-capped, never concurrently with vitest): `systemd-run --user --scope --quiet -p MemoryMax=1800M -p MemorySwapMax=1G env JAVA_HOME=$PWD/../.tools/jdk-21 PATH=$PWD/../.tools/jdk-21/bin:$PATH ./gradlew --no-daemon -q <compileJava|test|build>`; GameTests: `runGameTestServer` (MemoryMax=2400M). Client visuals cannot run here (no GPU); the user checks `docs/mod-guide.md` checklist. Any new UI action must go through a `ServerNet` core method and get a step in `FlowGameTests`.
- Install the bridge into a game dir: `scripts/install-bridge.sh <gameDir>` (Windows: `scripts/install-bridge.ps1`).

## Bench
- `scripts/bench.sh <task> [tag]`: headless builder (2 builds + auto critique) → JUDGES (default 2) parallel judges → `summary.json`, `bench/HISTORY.md`, one `SCORE ...` line.
- Tasks: t1-kiyomizu-site, t2-pagoda-site, t3-kiyomizu-flat, t4-machiya-interior (interior function; judges also see final-plan.jpg), t5-gothic-chapel, t6-octagon-tower (lakeside-1, water).
- Env: JUDGES (default 2), MAXI (1|2|3, default 2; 3 = two critique rounds), CRITIQUE=0 (disable), SKIP_BUILD=1, MODEL, EFFORT (builder --effort), JUDGE_MODEL.
- Harness: AGENT=claude|agy (builder; the critic follows it unless CRITIC_AGENT / CRITIC_MODEL), JUDGE_AGENT (default claude, keeps scores comparable). Each run writes normalized `session.json` (agy reports tokens, not $).
- No hard score target: read the judges' strengths/weaknesses first; scores are a reference only. Judges do not grade the site itself, only how the building meets it.
- Skills docs must stay task-neutral (guard test bans task-specific numbers/words).

## RULES
- Subagents never write or edit code (src/, test/, scripts/, skills/). All implementation is done by the main-conversation model. Subagents only do read-only scouting and run the bench.
- Never run the bench from the main conversation or poll it. One sonnet subagent per bench round runs `scripts/bench.sh`, reads `summary.json` + judge JSON, and returns a <=300-word digest. Runs are serial.
- Verify with unit tests. No render-and-look loops: at most one sanity render per change. Run the real builder end to end only at the end of a batch of changes.
