package voxelcraft.mod;

import net.neoforged.neoforge.common.ModConfigSpec;

/** Common config (config/voxelcraft-common.toml). Paths left empty fall back to <gameDir>/voxelcraft/... */
public final class Config {
    public static final ModConfigSpec SPEC;
    public static final ModConfigSpec.BooleanValue BRIDGE_AUTOSTART;
    public static final ModConfigSpec.ConfigValue<String> BRIDGE_DIR;
    public static final ModConfigSpec.ConfigValue<String> NODE_PATH;
    public static final ModConfigSpec.ConfigValue<String> CLAUDE_PATH;
    public static final ModConfigSpec.ConfigValue<String> AGENT;
    public static final ModConfigSpec.ConfigValue<String> AGENT_PATH;
    public static final ModConfigSpec.ConfigValue<String> MODEL;
    public static final ModConfigSpec.ConfigValue<String> EFFORT;
    public static final ModConfigSpec.IntValue PERMISSION_LEVEL;
    public static final ModConfigSpec.IntValue MAX_SCAN_VOLUME;
    public static final ModConfigSpec.IntValue SCAN_PER_TICK;
    public static final ModConfigSpec.IntValue INSTANT_PER_TICK;
    public static final ModConfigSpec.IntValue BUILDER_SPEED;
    public static final ModConfigSpec.IntValue BUILDER_RANGE;
    public static final ModConfigSpec.IntValue LINK_RADIUS;
    public static final ModConfigSpec.IntValue MAX_TURNS;
    public static final ModConfigSpec.IntValue TIMEOUT_MIN;

    static {
        ModConfigSpec.Builder b = new ModConfigSpec.Builder();
        b.push("bridge");
        BRIDGE_AUTOSTART = b.comment("Start the local Node bridge (voxelcraft serve) together with the server").define("autostart", true);
        BRIDGE_DIR = b.comment("Bridge install dir (contains dist/cli.js). Empty = <gameDir>/voxelcraft/bridge").define("dir", "");
        NODE_PATH = b.comment("Node.js executable (>= 20)").define("node", "node");
        AGENT = b.comment("Agent harness that runs the AI designer: 'claude' (Claude Code, Claude subscription) or 'agy' (Google Antigravity CLI, Gemini models). The bridge's src/agents can add more")
                .define("agent", "claude");
        AGENT_PATH = b.comment("Executable of the selected harness. Empty = 'claude' / 'agy' on PATH (for claude the 'claude' key below is also honoured)").define("agentPath", "");
        MODEL = b.comment("Model for design jobs, passed as --model (a Claude model id, or an agy model such as gemini-4-neon-high). Empty = the harness default").define("model", "");
        EFFORT = b.comment("Reasoning effort passed as --effort (low|medium|high|xhigh|max). Empty = the harness default").define("effort", "");
        CLAUDE_PATH = b.comment("Claude Code executable; it must be logged in with a Claude subscription (claude auth login). Empty = 'claude' on PATH").define("claude", "");
        MAX_TURNS = b.comment("Max agent turns per design job").defineInRange("maxTurns", 60, 10, 200);
        TIMEOUT_MIN = b.comment("Wall-clock limit per design job, minutes").defineInRange("timeoutMinutes", 45, 5, 180);
        b.pop();
        b.push("permissions");
        PERMISSION_LEVEL = b.comment("Permission level needed to start AI designs and use instant placement on a multiplayer server (singleplayer owner always may)").defineInRange("level", 2, 0, 4);
        b.pop();
        b.push("limits");
        MAX_SCAN_VOLUME = b.comment("Largest area (blocks) one scan may cover").defineInRange("maxScanVolume", 4_000_000, 1_000, 64_000_000);
        SCAN_PER_TICK = b.comment("Blocks read per server tick while scanning").defineInRange("scanPerTick", 65_536, 1_024, 1_048_576);
        INSTANT_PER_TICK = b.comment("Blocks placed per tick by instant (creative) placement and undo").defineInRange("instantPerTick", 4_096, 64, 262_144);
        BUILDER_SPEED = b.comment("Builder machine: blocks placed per second. 0 = automatic: scales with the design so any size finishes in about 3 minutes once all materials are there (at least 20/s, at most 400/s)")
                .defineInRange("builderBlocksPerSecond", 0, 0, 2000);
        BUILDER_RANGE = b.comment("Builder machine: max distance from the machine to any blueprint block").defineInRange("builderRange", 160, 16, 512);
        LINK_RADIUS = b.comment("Builder machine: max distance to a linked container").defineInRange("linkRadius", 16, 1, 64);
        b.pop();
        SPEC = b.build();
    }

    private Config() {}
}
