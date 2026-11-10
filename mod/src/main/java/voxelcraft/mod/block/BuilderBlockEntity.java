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
import voxelcraft.mod.build.BuildOrder;
import voxelcraft.mod.build.ItemRequirement;
import voxelcraft.mod.build.WorldWriter;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Builder machine (schematicannon-style, vanilla look): holds a blueprint and a 27-slot material buffer, pulls
 * materials from the buffer and from linked containers (anything exposing an item handler), digs out what the
 * design removes (drops go to the buffer) and places blocks one by one in build order, with particles and sound.
 * Runs while switched on and not powered by redstone. Missing materials either skip the block (retried on the
 * next pass) or pause the machine until they turn up.
 */
public class BuilderBlockEntity extends BlockEntity implements MenuProvider {
    public enum Status { NO_BLUEPRINT, OFF, POWERED, RUNNING, MISSING, RETRY, CHUNK, RANGE, DONE }

    public static final int BUFFER = 27, MAX_LINKS = 16, CHECKS_PER_STEP = 4096;

    public final ItemStackHandler items = new ItemStackHandler(1 + BUFFER) {
        @Override public boolean isItemValid(int slot, ItemStack st) { return slot == 0 ? st.is(ModRegistry.BLUEPRINT.get()) : !st.is(ModRegistry.BLUEPRINT.get()); }
        @Override public int getSlotLimit(int slot) { return slot == 0 ? 1 : 64; }
        @Override protected void onContentsChanged(int slot) {
            setChanged();
            if (slot == 0) planKey = null;
        }
    };

    private final List<BlockPos> links = new ArrayList<>();
    public boolean enabled = true;
    /** false: skip blocks with missing materials and retry later; true: wait at the first missing block. */
    public boolean pauseOnMissing;
    public Status status = Status.NO_BLUEPRINT;
    public int cursor, total, placed, currentY;
    /** Items missing on the current/last pass (shown in the GUI). */
    public final Map<Item, Integer> missing = new LinkedHashMap<>();
    /** Blocks the machine can never do here (unbreakable, containers in the way, no item exists). */
    public int blocked;

    private String planKey;
    private Blueprint bp;
    private Placement pl;
    private List<Blueprint.Entry> order = List.of();
    private final Map<Item, Integer> passMissing = new LinkedHashMap<>();
    private int passPlaced, passBlocked, cooldown, syncTimer;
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
        setChanged();
        sync();
        return on;
    }

    // ---------------------------------------------------------------- ticking

    public static void serverTick(Level level, BlockPos pos, BlockState state, BuilderBlockEntity be) { be.tick((ServerLevel) level); }

    private void tick(ServerLevel level) {
        if (++syncTimer >= 10) {
            syncTimer = 0;
            if (dirtySync) sync();
        }
        if (!ensurePlan(level)) return;
        if (!enabled) { setStatus(Status.OFF); return; }
        if (level.hasNeighborSignal(worldPosition)) { setStatus(Status.POWERED); return; }
        if (status == Status.DONE || status == Status.RANGE) return;
        if (cooldown > 0) { cooldown--; return; }
        cooldown = Config.BUILDER_INTERVAL.get() - 1;
        step(level);
    }

    private boolean ensurePlan(ServerLevel level) {
        ItemStack st = items.getStackInSlot(0);
        Placement p = st.get(ModRegistry.PLACEMENT.get());
        if (p == null) {
            if (bp != null || status != Status.NO_BLUEPRINT) clearPlan();
            return false;
        }
        BlueprintStore.Meta meta = BlueprintStore.get(level.getServer()).meta(p.id());
        String k = p + "@" + (meta == null ? -1 : meta.revision);
        if (k.equals(planKey) && bp != null) return true;
        Blueprint b = meta == null ? null : BlueprintStore.get(level.getServer()).get(p.id());
        if (b == null) {
            clearPlan();
            return false;
        }
        boolean resume = k.equals(planKey); // same plan after a reload: keep the cursor
        planKey = k;
        bp = b;
        pl = p;
        order = BuildOrder.sort(b.blocks);
        total = order.size();
        if (!resume) {
            cursor = placed = 0;
            entitiesDone = false;
            missing.clear();
            passMissing.clear();
            passPlaced = passBlocked = 0;
            blocked = 0;
        }
        BlockPos[] bounds = p.bounds(b);
        double r = Config.BUILDER_RANGE.get();
        boolean inRange = bounds[0].closerThan(worldPosition, r) && bounds[1].closerThan(worldPosition, r)
                && new BlockPos(bounds[0].getX(), bounds[0].getY(), bounds[1].getZ()).closerThan(worldPosition, r)
                && new BlockPos(bounds[1].getX(), bounds[0].getY(), bounds[0].getZ()).closerThan(worldPosition, r);
        setStatus(inRange ? Status.RUNNING : Status.RANGE);
        return true;
    }

    private void clearPlan() {
        bp = null;
        pl = null;
        planKey = null;
        order = List.of();
        total = cursor = placed = 0;
        missing.clear();
        setStatus(Status.NO_BLUEPRINT);
    }

    /** Restart from the first block (GUI button); also re-reads the blueprint. */
    public void restart() {
        planKey = null;
        bp = null;
        status = Status.NO_BLUEPRINT;
        cursor = placed = 0;
        setChanged();
    }

    /** One machine step: advance to the next cell that needs work and do it (at most one block). */
    void step(ServerLevel level) {
        for (int checks = 0; checks < CHECKS_PER_STEP; checks++) {
            if (cursor >= order.size()) {
                endPass(level);
                return;
            }
            Blueprint.Entry e = order.get(cursor);
            BlockPos at = pl.world(bp, e.pos());
            BlockState want = pl.state(e.state());
            if (!level.isInWorldBounds(at)) { cursor++; continue; }
            if (!level.isLoaded(at)) { setStatus(Status.CHUNK); return; }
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
                    return;
                }
                case BLOCKED -> {
                    cursor++;
                    passBlocked++;
                }
                case MISSING -> {
                    if (pauseOnMissing) {
                        setStatus(Status.MISSING);
                        cooldown = 20;
                        return;
                    }
                    cursor++;
                }
            }
        }
        dirtySync = true;
    }

    private enum Result { SKIP, DONE_ONE, BLOCKED, MISSING }

    private Result work(ServerLevel level, BlockPos at, BlockState want, BlockState have, Blueprint.Entry e) {
        if (want.isAir()) {
            if (have.isAir()) return Result.SKIP;
            return dig(level, at, have) ? Result.DONE_ONE : Result.BLOCKED;
        }
        if (have == want) return Result.SKIP;
        if (want.getBlock() instanceof LiquidBlock && !want.getFluidState().isSource()) return Result.SKIP; // flows from its source
        if (ItemRequirement.unplaceable(want)) return Result.BLOCKED;
        ItemStack cost = ItemRequirement.of(want);
        // something else in the way: dig it out first (fluids and replaceable plants are simply overwritten)
        boolean replaceable = have.isAir() || have.canBeReplaced() || have.getBlock() instanceof LiquidBlock;
        if (!replaceable && have.getBlock() != want.getBlock()) {
            if (!canDig(level, at, have)) return Result.BLOCKED;
        }
        if (!cost.isEmpty() && !take(level, cost, true)) {
            passMissing.merge(cost.getItem(), cost.getCount(), Integer::sum);
            return Result.MISSING;
        }
        if (!replaceable && have.getBlock() != want.getBlock()) dig(level, at, have);
        if (!cost.isEmpty()) take(level, cost, false);
        if (cost.is(Items.WATER_BUCKET) || cost.is(Items.LAVA_BUCKET)) store(level, new ItemStack(Items.BUCKET));
        WorldWriter.place(level, at, want, e.nbt(), true);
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
        level.levelEvent(2001, at, Block.getId(have)); // break particles + sound
        level.setBlock(at, net.minecraft.world.level.block.Blocks.AIR.defaultBlockState(), Block.UPDATE_ALL);
        return true;
    }

    private void effects(ServerLevel level, BlockPos at, BlockState s) {
        level.playSound(null, at, s.getSoundType(level, at, null).getPlaceSound(), SoundSource.BLOCKS, 0.6f, 0.9f + level.random.nextFloat() * 0.2f);
        level.sendParticles(new BlockParticleOption(ParticleTypes.BLOCK, s), at.getX() + 0.5, at.getY() + 0.5, at.getZ() + 0.5, 6, 0.3, 0.3, 0.3, 0.05);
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
    }

    private void readState(CompoundTag t) {
        enabled = !t.contains("enabled") || t.getBoolean("enabled");
        pauseOnMissing = t.getBoolean("pause");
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
    }

    @Override
    protected void saveAdditional(CompoundTag t, HolderLookup.Provider reg) {
        super.saveAdditional(t, reg);
        t.put("items", items.serializeNBT(reg));
        writeState(t);
        if (planKey != null) t.putString("plan", planKey);
        t.putBoolean("entitiesDone", entitiesDone);
    }

    @Override
    protected void loadAdditional(CompoundTag t, HolderLookup.Provider reg) {
        super.loadAdditional(t, reg);
        items.deserializeNBT(reg, t.getCompound("items"));
        readState(t);
        planKey = t.contains("plan") ? t.getString("plan") : null;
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
