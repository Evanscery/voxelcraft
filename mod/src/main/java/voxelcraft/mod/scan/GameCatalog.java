package voxelcraft.mod.scan;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.core.registries.Registries;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.packs.resources.Resource;
import net.minecraft.tags.TagKey;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.EmptyBlockGetter;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;
import net.neoforged.fml.ModList;
import voxelcraft.mod.VoxelCraft;
import voxelcraft.mod.bridge.BridgeManager;

import java.io.IOException;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

/**
 * What this game can build with, for the AI designer: every registered block (with its properties for modded
 * ones), its map colour and item, and the physics data the installed mods define. Physics is read from the
 * game's own data, not guessed:
 * <ul>
 * <li>Sable (the physics engine of Create Aeronautics): {@code data/<ns>/physics_block_properties/*.json},
 * {@code {"selector": "#tag" | "ns:block", "priority": n, "properties": {"sable:mass": x}}}; highest priority wins,
 * blocks without a rule weigh the default (1).</li>
 * <li>Create Aeronautics floating materials (levitite): {@code data/<ns>/floating_materials/*.json} with
 * {@code lift_strength} and {@code prevent_self_lift}.</li>
 * </ul>
 * Written to {@code <gameDir>/voxelcraft/catalog.json} on every scan; the scan's meta points to it.
 */
public final class GameCatalog {
    public static final String FORMAT = "voxelcraft-catalog@1";
    public static final double DEFAULT_MASS = 1.0;

    public static Path file() { return BridgeManager.root().resolve("catalog.json"); }

    /** One physics_block_properties rule (only the keys we use). */
    public record MassRule(String selector, int priority, double mass, String source) {}

    /** One floating material: which blocks, how strong. */
    public record Floating(List<String> blocks, double lift, boolean preventSelfLift, String source) {}

    /** Parse a physics_block_properties file; null when it sets no mass. */
    public static MassRule massRule(JsonObject j, String source) {
        if (!j.has("selector") || !j.has("properties") || !j.get("properties").isJsonObject()) return null;
        JsonObject p = j.getAsJsonObject("properties");
        if (!p.has("sable:mass")) return null;
        int prio = j.has("priority") ? j.get("priority").getAsInt() : 0;
        return new MassRule(j.get("selector").getAsString(), prio, p.get("sable:mass").getAsDouble(), source);
    }

    /**
     * Parse a floating_materials file. The target block may be named by a "block" / "blocks" / "selector" key;
     * without one the file name is the block (data/aeronautics/floating_materials/levitite.json → *:levitite).
     */
    public static Floating floating(JsonObject j, ResourceLocation file) {
        if (!j.has("lift_strength")) return null;
        List<String> blocks = new ArrayList<>();
        for (String k : new String[]{"block", "blocks", "selector", "target"}) {
            if (!j.has(k)) continue;
            JsonElement e = j.get(k);
            if (e.isJsonArray()) e.getAsJsonArray().forEach(x -> blocks.add(x.getAsString()));
            else if (e.isJsonPrimitive()) blocks.add(e.getAsString());
        }
        String name = file.getPath().substring(file.getPath().lastIndexOf('/') + 1).replace(".json", "");
        if (blocks.isEmpty()) blocks.add("?" + file.getNamespace() + ":" + name);
        boolean self = j.has("prevent_self_lift") && j.get("prevent_self_lift").getAsBoolean();
        return new Floating(blocks, j.get("lift_strength").getAsDouble(), self, file.toString());
    }

    /**
     * Resolve selectors to block ids. {@code tag} gives the member ids of a tag ("#ns:path" without '#');
     * "?ns:name" means "the block ns:name, else any block whose path is name".
     */
    public static List<String> select(String selector, Function<String, Collection<String>> tag, Collection<String> ids) {
        if (selector.startsWith("#")) return new ArrayList<>(tag.apply(selector.substring(1)));
        if (selector.startsWith("?")) {
            String id = selector.substring(1);
            if (ids.contains(id)) return List.of(id);
            String path = id.substring(id.indexOf(':') + 1);
            List<String> out = new ArrayList<>();
            for (String b : ids) if (b.substring(b.indexOf(':') + 1).equals(path)) out.add(b);
            return out;
        }
        return ids.contains(selector) ? List.of(selector) : List.of();
    }

    /** Mass per block id from the rules (highest priority wins; ties: the later rule). Blocks without a rule are absent. */
    public static Map<String, Double> masses(List<MassRule> rules, Function<String, Collection<String>> tag, Collection<String> ids) {
        Map<String, Double> mass = new HashMap<>();
        Map<String, Integer> prio = new HashMap<>();
        for (MassRule r : rules)
            for (String id : select(r.selector(), tag, ids)) {
                Integer p = prio.get(id);
                if (p == null || r.priority() >= p) {
                    prio.put(id, r.priority());
                    mass.put(id, r.mass());
                }
            }
        return mass;
    }

    // ------------------------------------------------------------------ building it from the running game

    public static Collection<String> tagMembers(String tag) {
        ResourceLocation rl = ResourceLocation.tryParse(tag);
        if (rl == null) return List.of();
        List<String> out = new ArrayList<>();
        BuiltInRegistries.BLOCK.getTag(TagKey.create(Registries.BLOCK, rl)).ifPresent(set -> set.forEach(h -> out.add(BuiltInRegistries.BLOCK.getKey(h.value()).toString())));
        return out;
    }

    private static Map<ResourceLocation, JsonObject> jsonFiles(MinecraftServer s, String dir) {
        Map<ResourceLocation, JsonObject> out = new LinkedHashMap<>();
        for (Map.Entry<ResourceLocation, Resource> e : s.getResourceManager().listResources(dir, rl -> rl.getPath().endsWith(".json")).entrySet()) {
            try (Reader r = e.getValue().openAsReader()) {
                JsonElement j = JsonParser.parseReader(r);
                if (j.isJsonObject()) out.put(e.getKey(), j.getAsJsonObject());
            } catch (IOException | RuntimeException ex) {
                VoxelCraft.LOG.warn("[voxelcraft] catalog: cannot read {}: {}", e.getKey(), ex.toString());
            }
        }
        return out;
    }

    /** Build on the server thread (registries + resource manager); writing can happen anywhere. */
    public static JsonObject build(MinecraftServer s) {
        List<String> ids = new ArrayList<>();
        for (Block b : BuiltInRegistries.BLOCK) ids.add(BuiltInRegistries.BLOCK.getKey(b).toString());

        List<MassRule> rules = new ArrayList<>();
        jsonFiles(s, "physics_block_properties").forEach((rl, j) -> {
            MassRule r = massRule(j, rl.toString());
            if (r != null) rules.add(r);
        });
        rules.sort((a, b) -> Integer.compare(a.priority(), b.priority()));
        Map<String, Double> mass = masses(rules, GameCatalog::tagMembers, ids);
        Map<String, JsonObject> floats = new HashMap<>();
        jsonFiles(s, "floating_materials").forEach((rl, j) -> {
            Floating f = floating(j, rl);
            if (f == null) return;
            for (String sel : f.blocks())
                for (String id : select(sel, GameCatalog::tagMembers, ids)) {
                    JsonObject o = new JsonObject();
                    o.addProperty("lift", f.lift());
                    if (f.preventSelfLift()) o.addProperty("noSelfLift", true);
                    floats.put(id, o);
                }
        });

        JsonObject blocks = new JsonObject();
        for (Block b : BuiltInRegistries.BLOCK) {
            String id = BuiltInRegistries.BLOCK.getKey(b).toString();
            JsonObject o = new JsonObject();
            BlockState d = b.defaultBlockState();
            try {
                o.addProperty("c", String.format("#%06x", d.getMapColor(EmptyBlockGetter.INSTANCE, BlockPos.ZERO).col & 0xffffff));
            } catch (RuntimeException ignored) { // a mod colouring from world data: no colour
            }
            if (!id.startsWith("minecraft:")) {
                // modded: properties and defaults (vanilla ones come from the vanilla assets on the Node side)
                JsonObject props = new JsonObject(), def = new JsonObject();
                for (Property<?> p : d.getProperties()) {
                    JsonArray vals = new JsonArray();
                    for (Object v : p.getPossibleValues()) vals.add(name(p, v));
                    props.add(p.getName(), vals);
                    def.addProperty(p.getName(), name(p, d.getValue(p)));
                }
                if (!props.isEmpty()) {
                    o.add("p", props);
                    o.add("d", def);
                }
                Item it = b.asItem();
                if (it == Items.AIR) o.addProperty("noItem", true);
                if (!d.canOcclude()) o.addProperty("open", true);
            }
            Double m = mass.get(id);
            if (m != null) o.addProperty("m", m);
            JsonObject f = floats.get(id);
            if (f != null) o.add("f", f);
            blocks.add(id, o);
        }

        JsonObject root = new JsonObject();
        root.addProperty("format", FORMAT);
        root.addProperty("mc", SharedConstants.getCurrentVersion().getName());
        JsonArray mods = new JsonArray();
        ModList.get().getMods().forEach(mi -> {
            JsonObject o = new JsonObject();
            o.addProperty("id", mi.getModId());
            o.addProperty("version", mi.getVersion().toString());
            mods.add(o);
        });
        root.add("mods", mods);
        JsonObject phys = new JsonObject();
        boolean sable = ModList.get().isLoaded("sable") || !rules.isEmpty();
        phys.addProperty("engine", sable ? "sable" : "none");
        phys.addProperty("defaultMass", DEFAULT_MASS);
        phys.addProperty("massRules", rules.size());
        phys.addProperty("floatingMaterials", floats.size());
        root.add("physics", phys);
        root.add("blocks", blocks);
        return root;
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private static String name(Property p, Object v) { return p.getName((Comparable) v); }

    public static void write(JsonObject catalog) throws IOException {
        Files.createDirectories(file().getParent());
        Files.writeString(file(), catalog.toString(), StandardCharsets.UTF_8);
    }

    private GameCatalog() {}
}
