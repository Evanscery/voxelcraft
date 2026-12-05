package voxelcraft.mod.block;

import net.minecraft.core.BlockPos;
import net.minecraft.core.HolderLookup;
import net.minecraft.core.particles.BlockParticleOption;
import net.minecraft.core.particles.ParticleTypes;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.nbt.LongTag;
import net.minecraft.nbt.Tag;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.chat.Component;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.protocol.game.ClientGamePacketListener;
import net.minecraft.network.protocol.game.ClientboundBlockEntityDataPacket;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.sounds.SoundSource;
import net.minecraft.world.MenuProvider;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.player.Inventory;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.inventory.AbstractContainerMenu;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.LiquidBlock;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.Vec3;
import net.neoforged.neoforge.capabilities.Capabilities;
import net.neoforged.neoforge.items.IItemHandler;
import net.neoforged.neoforge.items.ItemHandlerHelper;
import net.neoforged.neoforge.items.ItemStackHandler;
import org.jetbrains.annotations.Nullable;
import voxelcraft.mod.Config;
import voxelcraft.mod.ModRegistry;
import voxelcraft.mod.blueprint.Blueprint;
import voxelcraft.mod.blueprint.BlueprintStore;
import voxelcraft.mod.blueprint.Placement;
import voxelcraft.mod.build.BuildPlan;
import voxelcraft.mod.build.ItemRequirement;
import voxelcraft.mod.build.WorldWriter;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Builder machine (schematicannon-style, vanilla look): holds a blueprint and a 27-slot material buffer, pulls
 * materials from the buffer and from linked containers (anything exposing an item handler), digs out what the
 * design removes (drops go to the buffer) and places blocks in build order, with particles and sound.
 * <p>
 * It never starts by itself: inserting a blueprint shows the full material check (need / in storage / missing for
 * everything still to build) and waits for the player to press Start. Speed scales with the design size.
 * Doors, tall plants and beds are placed as a pair once their one item is paid; never a free half.
 * Runs while started and not powered by redstone. Missing materials either skip the block (retried on the
 * next pass) or pause the machine until they turn up.
 */
public class BuilderBlockEntity extends BlockEntity implements MenuProvider {
    public enum Status { NO_BLUEPRINT, OFF, POWERED, RUNNING, MISSING, RETRY, CHUNK, RANGE, DONE }

    /** One row of the material check: item, still needed for the unbuilt part, available in buffer + linked containers. */
    public record Mat(Item item, int need, int have) {
        public int missing() { return Math.max(0, need - have); }
    }

    public static final int BUFFER = 27, MAX_LINKS = 16, CHECKS_PER_TICK = 16384, REPORT_ROWS = 48, REPORT_EVERY = 40;

    public final ItemStackHandler items = new ItemStackHandler(1 + BUFFER) {
        @Override public boolean isItemValid(int slot, ItemStack st) { return slot == 0 ? st.is(ModRegistry.BLUEPRINT.get()) : !st.is(ModRegistry.BLUEPRINT.get()); }
        @Override public int getSlotLimit(int slot) { return slot == 0 ? 1 : 64; }
        @Override protected void onContentsChanged(int slot) {
            setChanged();
            if (slot == 0) planKey = null;
            reportTimer = REPORT_EVERY; // re-count soon
        }
    };

    private final List<BlockPos> links = new ArrayList<>();
    /** Started by the player (GUI Start). Off whenever a different blueprint is put in. */
    public boolean enabled;
    /** false: skip blocks with missing materials and retry later; true: wait at the first missing block. */
    public boolean pauseOnMissing;
    /** Also clear every cell of the design box the design does not use (replace whatever stands there). */
    public boolean clearArea;
    public Status status = Status.NO_BLUEPRINT;
    public int cursor, total, placed, currentY, rate;
    /** Cells still to do (place or dig) at the last material check. */
    public int todo;
    /** Material check for everything not built yet, most missing first (synced to the GUI). */
    public final List<Mat> report = new ArrayList<>();
    /** Items missing on the current/last pass. */
    public final Map<Item, Integer> missing = new LinkedHashMap<>();
    /** Blocks the machine can never do here (unbreakable, containers in the way, no item exists). */
    public int blocked;

    private String planKey, blueprintKey;
    private Blueprint bp;
    private Placement pl;
    private List<Blueprint.Entry> order = List.of();
    private final Map<Item, Integer> passMissing = new LinkedHashMap<>();
    private int passPlaced, passBlocked, cooldown, syncTimer, reportTimer = REPORT_EVERY, checksLeft, fxLeft;
    private double budget;
    private boolean entitiesDone, dirtySync;

    public BuilderBlockEntity(BlockPos pos, BlockState s) { super(ModRegistry.BUILDER_BE.get(), pos, s); }

    public List<BlockPos> links() { return links; }

    /** Toggle a linked container; returns true when it is now linked. */
    public boolean toggleLink(BlockPos p) {
        boolean on;
        if (links.remove(p)) on = false;
        else {
            if (links.size() >= MAX_LINKS) links.remove(0);
            links.add(p);
            on = true;
        }
        reportTimer = REPORT_EVERY;
        setChanged();
        sync();
        return on;
    }

    /** Blocks per second: configured, or automatic (about 3 minutes for any size, 20..400/s). */
    public static int speedFor(int cells) {
        int cfg = Config.BUILDER_SPEED.get();
        if (cfg > 0) return cfg;
        return Math.max(20, Math.min(400, (int) Math.ceil(cells / 180.0)));
    }

    // ---------------------------------------------------------------- ticking

    public static void serverTick(Level level, BlockPos pos, BlockState state, BuilderBlockEntity be) { be.tick((ServerLevel) level); }

    private void tick(ServerLevel level) {
        if (++syncTimer >= 10) {
            syncTimer = 0;
            if (dirtySync) sync();
        }
        if (!ensurePlan(level)) return;
        if (++reportTimer >= REPORT_EVERY) {
            reportTimer = 0;
            refreshReport(level);
        }
        if (!enabled) { setStatus(Status.OFF); return; }
        if (level.hasNeighborSignal(worldPosition)) { setStatus(Status.POWERED); return; }
        if (status == Status.DONE || status == Status.RANGE) return;
        if (status == Status.OFF || status == Status.POWERED) setStatus(Status.RUNNING);
        if (cooldown > 0) { cooldown--; return; }
        rate = speedFor(total);
        budget = Math.min(budget + rate / 20.0, rate / 20.0 + 1);
        checksLeft = CHECKS_PER_TICK;
        fxLeft = 3;
        while (budget >= 1 && checksLeft > 0) {
            if (!step(level)) break; // pass ended, waiting for a chunk / materials, or out of checks
            budget -= 1;
        }
    }

    private boolean ensurePlan(ServerLevel level) {
        ItemStack st = items.getStackInSlot(0);
        Placement p = st.get(ModRegistry.PLACEMENT.get());
        if (p == null) {
            if (bp != null || status != Status.NO_BLUEPRINT) clearPlan();
            return false;
        }
        BlueprintStore.Meta meta = BlueprintStore.get(level.getServer()).meta(p.id());
        String bk = p + "@" + (meta == null ? -1 : meta.revision);
        String k = bk + (clearArea ? "#clear" : "");
        if (k.equals(planKey) && bp != null) return true;
        Blueprint b = meta == null ? null : BlueprintStore.get(level.getServer()).get(p.id());
        if (b == null) {
            clearPlan();
            return false;
        }
        boolean resume = k.equals(planKey); // same plan after a reload: keep the cursor
        boolean sameBlueprint = bk.equals(blueprintKey);
        planKey = k;
        blueprintKey = bk;
        bp = b;
        pl = p;
        order = BuildPlan.entries(b, clearArea);
        total = order.size();
        if (!resume) {
            cursor = 0;
            entitiesDone = false;
            missing.clear();
            passMissing.clear();
            passPlaced = passBlocked = 0;
            blocked = 0;
            if (!sameBlueprint) {
                placed = 0;
                enabled = false; // a new blueprint never starts by itself: check the materials first
            }
        }
        BlockPos[] bounds = p.bounds(b);
        double r = Config.BUILDER_RANGE.get();
        boolean inRange = bounds[0].closerThan(worldPosition, r) && bounds[1].closerThan(worldPosition, r)
                && new BlockPos(bounds[0].getX(), bounds[0].getY(), bounds[1].getZ()).closerThan(worldPosition, r)
                && new BlockPos(bounds[1].getX(), bounds[0].getY(), bounds[0].getZ()).closerThan(worldPosition, r);
        setStatus(!inRange ? Status.RANGE : enabled ? Status.RUNNING : Status.OFF);
        refreshReport(level);
        return true;
    }

    private void clearPlan() {
        bp = null;
        pl = null;
        planKey = null;
        order = List.of();
        total = cursor = placed = todo = 0;
        missing.clear();
        report.clear();
        setStatus(Status.NO_BLUEPRINT);
    }

    /** Restart from the first block (GUI button); also re-reads the blueprint. */
    public void restart() {
        planKey = null;
        bp = null;
        status = Status.NO_BLUEPRINT;
        cursor = 0;
        setChanged();
    }

    /** GUI: start / stop. Starting after DONE or RETRY re-checks the whole design. */
    public void setEnabled(boolean on) {
        enabled = on;
        if (on && (status == Status.DONE || status == Status.RETRY)) {
            cursor = 0;
            entitiesDone = false;
            status = Status.RUNNING;
        }
        setChanged();
        dirtySync = true;
    }

    public void setClearArea(boolean on) {
        if (clearArea == on) return;
        clearArea = on;
        planKey = null; // rebuild the order (same blueprint: stays started / stopped)
        bp = null;
        setChanged();
        dirtySync = true;
    }

    // ---------------------------------------------------------------- material check

    /** What the cell still costs, or EMPTY when it is done / free / impossible. Upper halves are paid by their lower half. */
    private ItemStack pending(ServerLevel level, Blueprint.Entry e, int[] cells) {
        BlockPos at = pl.world(bp, e.pos());
        BlockState want = pl.state(e.state());
        if (!level.isInWorldBounds(at)) return ItemStack.EMPTY;
        BlockState have = level.isLoaded(at) ? level.getBlockState(at) : null;
        if (want.isAir()) {
            if (have == null || !have.isAir()) cells[0]++;
            return ItemStack.EMPTY;
        }
        if (have == want || ItemRequirement.upperHalf(want)) return ItemStack.EMPTY;
        if (want.getBlock() instanceof LiquidBlock && !want.getFluidState().isSource()) return ItemStack.EMPTY;
        if (ItemRequirement.unplaceable(want)) return ItemStack.EMPTY;
        cells[0]++;
        return ItemRequirement.of(want);
    }

    /** Recount need / have for everything not built yet (every 2 s and whenever something changes). */
    public void refreshReport(ServerLevel level) {
        if (bp == null) return;
        Map<Item, Integer> need = new LinkedHashMap<>();
        int[] cells = {0};
        for (Blueprint.Entry e : order) {
            ItemStack c = pending(level, e, cells);
            if (!c.isEmpty()) need.merge(c.getItem(), c.getCount(), Integer::sum);
        }
        if (!entitiesDone) for (Blueprint.EntityEntry en : bp.entities) {
            ItemStack c = ItemRequirement.ofEntity(en.nbt(), level);
            if (!c.isEmpty()) need.merge(c.getItem(), 1, Integer::sum);
        }
        Map<Item, Integer> have = counts(level);
        List<Mat> rows = new ArrayList<>();
        need.forEach((it, n) -> rows.add(new Mat(it, n, have.getOrDefault(it, 0))));
        rows.sort(Comparator.comparingInt(Mat::missing).reversed().thenComparing(Comparator.comparingInt(Mat::need).reversed()));
        List<Mat> top = rows.subList(0, Math.min(REPORT_ROWS, rows.size()));
        if (!top.equals(report) || todo != cells[0]) {
            report.clear();
            report.addAll(top);
            todo = cells[0];
            dirtySync = true;
        }
    }

    public int missingTotal() { return report.stream().mapToInt(Mat::missing).sum(); }

    /** Everything in the buffer and linked containers, by item. */
    private Map<Item, Integer> counts(ServerLevel level) {
        Map<Item, Integer> m = new HashMap<>();
        for (IItemHandler h : sources(level))
            for (int s = 0; s < h.getSlots(); s++) {
                ItemStack st = h.getStackInSlot(s);
                if (!st.isEmpty()) m.merge(st.getItem(), st.getCount(), Integer::sum);
            }
        return m;
    }

    // ---------------------------------------------------------------- building

    /** One machine step: advance to the next cell that needs work and do it. Returns false when it must stop this tick. */
    boolean step(ServerLevel level) {
        while (checksLeft-- > 0) {
            if (cursor >= order.size()) {
                endPass(level);
                return false;
            }
            Blueprint.Entry e = order.get(cursor);
            BlockPos at = pl.world(bp, e.pos());
            BlockState want = pl.state(e.state());
            if (!level.isInWorldBounds(at)) { cursor++; continue; }
            if (!level.isLoaded(at)) { setStatus(Status.CHUNK); return false; }
            BlockState have = level.getBlockState(at);
            currentY = at.getY();
            Result r = work(level, at, want, have, e);
            switch (r) {
                case SKIP -> cursor++;
                case DONE_ONE -> {
                    cursor++;
                    placed++;
                    passPlaced++;
                    setStatus(Status.RUNNING);
                    dirtySync = true;
                    return true;
                }
                case BLOCKED -> {
                    cursor++;
                    passBlocked++;
                }
                case MISSING -> {
                    if (pauseOnMissing) {
                        setStatus(Status.MISSING);
                        cooldown = 20;
                        return false;
                    }
                    cursor++;
                }
            }
        }
        dirtySync = true;
        return false;
    }

    private enum Result { SKIP, DONE_ONE, BLOCKED, MISSING }

    private boolean replaceable(BlockState have) {
        return have.isAir() || have.canBeReplaced() || have.getBlock() instanceof LiquidBlock;
    }

    private Result work(ServerLevel level, BlockPos at, BlockState want, BlockState have, Blueprint.Entry e) {
        if (want.isAir()) {
            if (have.isAir()) return Result.SKIP;
            if (have.getBlock() instanceof LiquidBlock && !have.getFluidState().isSource()) return Result.SKIP; // flowing water drains by itself
            return dig(level, at, have) ? Result.DONE_ONE : Result.BLOCKED;
        }
        if (have == want) return Result.SKIP;
        if (want.getBlock() instanceof LiquidBlock && !want.getFluidState().isSource()) return Result.SKIP; // flows from its source
        if (ItemRequirement.upperHalf(want)) {
            // only ever placed next to its paid-for lower half (fixes a door whose top got lost); never on its own
            BuildPlan.Half lower = BuildPlan.lowerOf(at, want);
            if (lower == null || level.getBlockState(lower.pos()) != lower.state()) return Result.SKIP;
            if (!replaceable(have) && have.getBlock() != want.getBlock() && !canDig(level, at, have)) return Result.BLOCKED;
            if (!replaceable(have) && have.getBlock() != want.getBlock()) dig(level, at, have);
            WorldWriter.place(level, at, want, e.nbt(), true);
            return Result.DONE_ONE;
        }
        if (ItemRequirement.unplaceable(want)) return Result.BLOCKED;
        ItemStack cost = ItemRequirement.of(want);
        // something else in the way: dig it out first (fluids and replaceable plants are simply overwritten)
        boolean clear = replaceable(have) || have.getBlock() == want.getBlock();
        if (!clear && !canDig(level, at, have)) return Result.BLOCKED;
        BuildPlan.Half upper = BuildPlan.upperOf(at, want);
        BlockState upperHave = null;
        if (upper != null) {
            if (!level.isInWorldBounds(upper.pos()) || !level.isLoaded(upper.pos())) return Result.BLOCKED;
            upperHave = level.getBlockState(upper.pos());
            if (upperHave != upper.state() && !replaceable(upperHave) && !canDig(level, upper.pos(), upperHave)) return Result.BLOCKED;
        }
        if (!cost.isEmpty() && !take(level, cost, true)) {
            passMissing.merge(cost.getItem(), cost.getCount(), Integer::sum);
            return Result.MISSING;
        }
        if (!clear) dig(level, at, have);
        if (upper != null && upperHave != upper.state() && !replaceable(upperHave)) dig(level, upper.pos(), upperHave);
        if (!cost.isEmpty()) take(level, cost, false);
        if (cost.is(Items.WATER_BUCKET) || cost.is(Items.LAVA_BUCKET)) store(level, new ItemStack(Items.BUCKET));
        WorldWriter.place(level, at, want, e.nbt(), true);
        if (upper != null && upperHave != upper.state()) WorldWriter.place(level, upper.pos(), upper.state(), null, true);
        effects(level, at, want);
        return Result.DONE_ONE;
    }

    private boolean canDig(ServerLevel level, BlockPos at, BlockState have) {
        if (have.getDestroySpeed(level, at) < 0) return false;
        if (at.equals(worldPosition) || links.contains(at)) return false;
        // never break containers (their contents would be lost or duplicated)
        return level.getBlockEntity(at) == null || level.getCapability(Capabilities.ItemHandler.BLOCK, at, null) == null;
    }

    private boolean dig(ServerLevel level, BlockPos at, BlockState have) {
        if (have.getBlock() instanceof LiquidBlock) {
            level.setBlock(at, net.minecraft.world.level.block.Blocks.AIR.defaultBlockState(), Block.UPDATE_ALL);
            return true;
        }
        if (!canDig(level, at, have)) return false;
        BlockEntity be = level.getBlockEntity(at);
        for (ItemStack drop : Block.getDrops(have, level, at, be)) store(level, drop);
        if (fxLeft > 0) level.levelEvent(2001, at, Block.getId(have)); // break particles + sound
        // no neighbour updates: digging a lot of terrain must not trigger sand/water cascades mid-build
        level.setBlock(at, net.minecraft.world.level.block.Blocks.AIR.defaultBlockState(), Block.UPDATE_CLIENTS);
        return true;
    }

    /** Sound and particles for the first few blocks each tick (at hundreds of blocks per second that is plenty). */
    private void effects(ServerLevel level, BlockPos at, BlockState s) {
        if (fxLeft-- <= 0) return;
        level.playSound(null, at, s.getSoundType(level, at, null).getPlaceSound(), SoundSource.BLOCKS, 0.6f, 0.9f + level.random.nextFloat() * 0.2f);
        level.sendParticles(new BlockParticleOption(ParticleTypes.BLOCK, s), at.getX() + 0.5, at.getY() + 0.5, at.getZ() + 0.5, 6, 0.3, 0.3, 0.3, 0.05);
        if (fxLeft < 2) return;
        // a short spark trail from the machine to the block
        Vec3 from = Vec3.atCenterOf(worldPosition).add(0, 0.6, 0), to = Vec3.atCenterOf(at);
        int n = (int) Math.min(12, Math.max(3, from.distanceTo(to) / 2));
        for (int i = 1; i <= n; i++) {
            Vec3 p = from.lerp(to, i / (double) n);
            level.sendParticles(ParticleTypes.ELECTRIC_SPARK, p.x, p.y, p.z, 1, 0, 0, 0, 0);
        }
    }

    private void endPass(ServerLevel level) {
        if (!entitiesDone && passMissing.isEmpty()) {
            entitiesDone = true;
            for (Blueprint.EntityEntry en : bp.entities) {
                ItemStack cost = ItemRequirement.ofEntity(en.nbt(), level);
                if (!cost.isEmpty() && !take(level, cost, false)) {
                    passMissing.merge(cost.getItem(), 1, Integer::sum);
                    continue;
                }
                Entity spawned = WorldWriter.spawn(level, bp, pl, en);
                if (spawned != null) placed++;
            }
        }
        missing.clear();
        missing.putAll(passMissing);
        blocked = passBlocked;
        boolean progress = passPlaced > 0;
        passMissing.clear();
        passPlaced = passBlocked = 0;
        cursor = 0;
        dirtySync = true;
        refreshReport(level);
        if (missing.isEmpty()) setStatus(Status.DONE);
        else {
            setStatus(Status.RETRY);
            cooldown = progress ? 20 : 100;
        }
    }

    // ---------------------------------------------------------------- materials

    private List<IItemHandler> sources(ServerLevel level) {
        List<IItemHandler> out = new ArrayList<>();
        out.add(new BufferView());
        for (BlockPos l : links) {
            if (!level.isLoaded(l)) continue;
            IItemHandler h = level.getCapability(Capabilities.ItemHandler.BLOCK, l, null);
            if (h != null) out.add(h);
        }
        return out;
    }

    /** Take {@code want} (item + count, components ignored) from buffer then links; all or nothing. */
    boolean take(ServerLevel level, ItemStack want, boolean simulate) {
        List<IItemHandler> src = sources(level);
        int need = want.getCount();
        for (IItemHandler h : src)
            for (int s = 0; s < h.getSlots() && need > 0; s++)
                if (h.getStackInSlot(s).is(want.getItem())) need -= h.extractItem(s, need, true).getCount();
        if (need > 0) return false;
        if (simulate) return true;
        need = want.getCount();
        for (IItemHandler h : src)
            for (int s = 0; s < h.getSlots() && need > 0; s++)
                if (h.getStackInSlot(s).is(want.getItem())) need -= h.extractItem(s, need, false).getCount();
        return true;
    }

    /** Put an item into the buffer (dug-out blocks, empty buckets); overflow drops on top of the machine. */
    private void store(ServerLevel level, ItemStack st) {
        ItemStack left = ItemHandlerHelper.insertItemStacked(new BufferView(), st, false);
        if (!left.isEmpty()) Block.popResource(level, worldPosition.above(), left);
    }

    /** The 27 buffer slots without the blueprint slot (also what hoppers and pipes see). */
    public final class BufferView implements IItemHandler {
        @Override public int getSlots() { return BUFFER; }
        @Override public ItemStack getStackInSlot(int s) { return items.getStackInSlot(s + 1); }
        @Override public ItemStack insertItem(int s, ItemStack st, boolean sim) { return items.insertItem(s + 1, st, sim); }
        @Override public ItemStack extractItem(int s, int n, boolean sim) { return items.extractItem(s + 1, n, sim); }
        @Override public int getSlotLimit(int s) { return items.getSlotLimit(s + 1); }
        @Override public boolean isItemValid(int s, ItemStack st) { return items.isItemValid(s + 1, st); }
    }

    // ---------------------------------------------------------------- state / sync

    private void setStatus(Status s) {
        if (status != s) {
            status = s;
            dirtySync = true;
            setChanged();
            if (level != null) {
                BlockState st = getBlockState();
                boolean active = s == Status.RUNNING;
                if (st.hasProperty(BuilderBlock.ACTIVE) && st.getValue(BuilderBlock.ACTIVE) != active)
                    level.setBlock(worldPosition, st.setValue(BuilderBlock.ACTIVE, active), Block.UPDATE_CLIENTS);
            }
        }
    }

    private void sync() {
        dirtySync = false;
        if (level != null && !level.isClientSide) level.sendBlockUpdated(worldPosition, getBlockState(), getBlockState(), Block.UPDATE_CLIENTS);
    }

    private void writeState(CompoundTag t) {
        t.putBoolean("enabled", enabled);
        t.putBoolean("pause", pauseOnMissing);
        t.putBoolean("clear", clearArea);
        t.putInt("rate", rate);
        t.putInt("todo", todo);
        t.putString("status", status.name());
        t.putInt("cursor", cursor);
        t.putInt("total", total);
        t.putInt("placed", placed);
        t.putInt("y", currentY);
        t.putInt("blocked", blocked);
        ListTag ls = new ListTag();
        for (BlockPos p : links) ls.add(LongTag.valueOf(p.asLong()));
        t.put("links", ls);
        CompoundTag m = new CompoundTag();
        int n = 0;
        for (Map.Entry<Item, Integer> e : missing.entrySet()) {
            if (n++ >= 64) break;
            m.putInt(BuiltInRegistries.ITEM.getKey(e.getKey()).toString(), e.getValue());
        }
        t.put("missing", m);
        ListTag rep = new ListTag();
        for (Mat r : report) {
            CompoundTag x = new CompoundTag();
            x.putString("i", BuiltInRegistries.ITEM.getKey(r.item()).toString());
            x.putInt("n", r.need());
            x.putInt("h", r.have());
            rep.add(x);
        }
        t.put("report", rep);
    }

    private void readState(CompoundTag t) {
        enabled = t.getBoolean("enabled");
        pauseOnMissing = t.getBoolean("pause");
        clearArea = t.getBoolean("clear");
        rate = t.getInt("rate");
        todo = t.getInt("todo");
        try {
            status = Status.valueOf(t.getString("status"));
        } catch (IllegalArgumentException ex) {
            status = Status.NO_BLUEPRINT;
        }
        cursor = t.getInt("cursor");
        total = t.getInt("total");
        placed = t.getInt("placed");
        currentY = t.getInt("y");
        blocked = t.getInt("blocked");
        links.clear();
        for (Tag x : t.getList("links", Tag.TAG_LONG)) links.add(BlockPos.of(((LongTag) x).getAsLong()));
        missing.clear();
        CompoundTag m = t.getCompound("missing");
        for (String k : m.getAllKeys()) {
            ResourceLocation rl = ResourceLocation.tryParse(k);
            if (rl != null) BuiltInRegistries.ITEM.getOptional(rl).ifPresent(i -> missing.put(i, m.getInt(k)));
        }
        report.clear();
        for (Tag x : t.getList("report", Tag.TAG_COMPOUND)) {
            CompoundTag c = (CompoundTag) x;
            ResourceLocation rl = ResourceLocation.tryParse(c.getString("i"));
            if (rl != null) BuiltInRegistries.ITEM.getOptional(rl).ifPresent(i -> report.add(new Mat(i, c.getInt("n"), c.getInt("h"))));
        }
    }

    @Override
    protected void saveAdditional(CompoundTag t, HolderLookup.Provider reg) {
        super.saveAdditional(t, reg);
        t.put("items", items.serializeNBT(reg));
        writeState(t);
        if (planKey != null) t.putString("plan", planKey);
        if (blueprintKey != null) t.putString("bpkey", blueprintKey);
        t.putBoolean("entitiesDone", entitiesDone);
    }

    @Override
    protected void loadAdditional(CompoundTag t, HolderLookup.Provider reg) {
        super.loadAdditional(t, reg);
        items.deserializeNBT(reg, t.getCompound("items"));
        readState(t);
        planKey = t.contains("plan") ? t.getString("plan") : null;
        blueprintKey = t.contains("bpkey") ? t.getString("bpkey") : null;
        entitiesDone = t.getBoolean("entitiesDone");
        bp = null; // re-resolved on the next tick (resumes when the plan key still matches)
    }

    @Override
    public CompoundTag getUpdateTag(HolderLookup.Provider reg) {
        CompoundTag t = new CompoundTag();
        writeState(t);
        return t;
    }

    @Override
    public void handleUpdateTag(CompoundTag t, HolderLookup.Provider reg) { readState(t); }

    @Override
    public @Nullable Packet<ClientGamePacketListener> getUpdatePacket() { return ClientboundBlockEntityDataPacket.create(this); }

    @Override
    public void onDataPacket(net.minecraft.network.Connection net, ClientboundBlockEntityDataPacket pkt, HolderLookup.Provider reg) {
        readState(pkt.getTag());
    }

    // ---------------------------------------------------------------- menu

    @Override
    public Component getDisplayName() { return Component.translatable("block.voxelcraft.builder"); }

    @Override
    public @Nullable AbstractContainerMenu createMenu(int id, Inventory inv, Player p) { return new BuilderMenu(id, inv, this); }

    public void writeMenu(RegistryFriendlyByteBuf buf) { buf.writeBlockPos(worldPosition); }

    public boolean stillValid(Player p) {
        return level != null && level.getBlockEntity(worldPosition) == this && p.distanceToSqr(Vec3.atCenterOf(worldPosition)) <= 64;
    }
}
