package voxelcraft.mod.gametest;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.Vec3i;
import net.minecraft.gametest.framework.GameTest;
import net.minecraft.gametest.framework.GameTestHelper;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.players.ServerOpListEntry;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.ChestBlock;
import net.minecraft.world.level.block.entity.ChestBlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.world.level.block.state.properties.DoubleBlockHalf;
import net.neoforged.neoforge.gametest.GameTestHolder;
import net.neoforged.neoforge.gametest.PrefixGameTestTemplate;
import voxelcraft.mod.ModRegistry;
import voxelcraft.mod.VoxelCraft;
import voxelcraft.mod.block.BuilderBlockEntity;
import voxelcraft.mod.blueprint.Blueprint;
import voxelcraft.mod.blueprint.BlueprintStore;
import voxelcraft.mod.blueprint.Placement;
import voxelcraft.mod.bridge.BridgeManager;
import voxelcraft.mod.design.DesignJobs;
import voxelcraft.mod.net.Payloads;
import voxelcraft.mod.net.ServerNet;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Function;

/**
 * The whole player journey against a fake bridge (no Node, no model), through the same server entry points the
 * VoxelCraft screen's buttons call: wand selection → scan + design → job finishes → take the blueprint →
 * revise it from the job → the revision shows up in the player's job list → put the revision in hand (keeping where
 * the player moved it) → builder: nothing happens before Start, material check, Start → built.
 */
@GameTestHolder(VoxelCraft.MODID)
@PrefixGameTestTemplate(false)
public final class FlowGameTests {
    /** Stands in for {@code voxelcraft serve}: accepts jobs, reports "running" on the first poll and "done" on the next. */
    static final class FakeBridge implements BridgeManager.Transport {
        final Map<String, JsonObject> jobs = new LinkedHashMap<>();
        final Map<String, Integer> polls = new LinkedHashMap<>();
        final List<JsonObject> submitted = new ArrayList<>();
        final Function<JsonObject, Path> result;
        final int[] origin, size;

        FakeBridge(int[] origin, int[] size, Function<JsonObject, Path> result) {
            this.origin = origin;
            this.size = size;
            this.result = result;
        }

        @Override
        public synchronized CompletableFuture<JsonElement> call(String method, String path, JsonObject body) {
            if ("POST".equals(method) && "/jobs".equals(path)) {
                submitted.add(body.deepCopy());
                if ("revise".equals(body.get("kind").getAsString())) {
                    JsonObject parent = jobs.get(body.get("parent").getAsString());
                    if (parent == null || !"done".equals(parent.get("status").getAsString()))
                        return CompletableFuture.failedFuture(new BridgeManager.BridgeException("parent not done"));
                }
                JsonObject j = body.deepCopy();
                j.addProperty("id", "gt" + System.nanoTime() + "-" + jobs.size());
                j.addProperty("status", "queued");
                j.addProperty("phase", "queued");
                jobs.put(j.get("id").getAsString(), j);
                return CompletableFuture.completedFuture(j.deepCopy());
            }
            if (path.startsWith("/jobs/")) {
                JsonObject j = jobs.get(path.substring(6));
                if (j == null) return CompletableFuture.failedFuture(new BridgeManager.BridgeException("no such job"));
                if ("DELETE".equals(method)) {
                    j.addProperty("status", "cancelled");
                    JsonObject r = new JsonObject();
                    r.addProperty("cancelled", true);
                    return CompletableFuture.completedFuture(r);
                }
                int n = polls.merge(j.get("id").getAsString(), 1, Integer::sum);
                if (n == 1) {
                    j.addProperty("status", "running");
                    j.addProperty("phase", "build");
                    j.addProperty("iteration", 1);
                    j.addProperty("maxIterations", 2);
                } else if (!"done".equals(j.get("status").getAsString())) {
                    j.addProperty("status", "done");
                    j.addProperty("phase", "done");
                    j.addProperty("iteration", 2);
                    j.addProperty("critique", "looks fine");
                    JsonObject res = new JsonObject();
                    res.addProperty("nbt", result.apply(j).toString());
                    res.addProperty("materials", "");
                    res.addProperty("summary", "test");
                    res.add("origin", arr(origin));
                    res.add("size", arr(size));
                    j.add("result", res);
                }
                return CompletableFuture.completedFuture(j.deepCopy());
            }
            JsonObject ok = new JsonObject();
            ok.addProperty("ok", true);
            return CompletableFuture.completedFuture(ok);
        }

        private static JsonArray arr(int[] v) {
            JsonArray a = new JsonArray();
            for (int x : v) a.add(x);
            return a;
        }
    }

    private static final String UNKNOWN = "minecraft:waxed_copper_planks";

    @GameTest(template = "empty", timeoutTicks = 1200)
    public static void designReviseBuild(GameTestHelper h) throws Exception {
        var server = h.getLevel().getServer();
        // the wand selection: 6 × 5 × 6 starting at local (0,1,0); the bridge exports exactly that box
        BlockPos a = h.absolutePos(new BlockPos(0, 1, 0)), b = h.absolutePos(new BlockPos(5, 5, 5));
        int[] origin = {Math.min(a.getX(), b.getX()), a.getY(), Math.min(a.getZ(), b.getZ())};
        BlockPos o = new BlockPos(origin[0], origin[1], origin[2]);
        Vec3i size = new Vec3i(6, 5, 6);

        // v1: stone floor, a plank, a door; v2 (the revision): + a second plank + one cell with a block this game lacks
        Blueprint v1 = new Blueprint("t", "v1", o, size);
        for (int x = 1; x <= 2; x++)
            for (int z = 1; z <= 2; z++) v1.blocks.add(new Blueprint.Entry(new BlockPos(x, 0, z), Blocks.STONE.defaultBlockState(), null));
        v1.blocks.add(new Blueprint.Entry(new BlockPos(1, 1, 1), Blocks.OAK_PLANKS.defaultBlockState(), null));
        BlockState door = Blocks.OAK_DOOR.defaultBlockState();
        v1.blocks.add(new Blueprint.Entry(new BlockPos(4, 0, 1), door, null));
        v1.blocks.add(new Blueprint.Entry(new BlockPos(4, 1, 1), door.setValue(BlockStateProperties.DOUBLE_BLOCK_HALF, DoubleBlockHalf.UPPER), null));
        Blueprint v2 = new Blueprint("t", "v2", o, size);
        v2.blocks.addAll(v1.blocks);
        v2.blocks.add(new Blueprint.Entry(new BlockPos(2, 1, 1), Blocks.OAK_PLANKS.defaultBlockState(), null));
        List<Path> temp = new ArrayList<>();
        FakeBridge bridge = new FakeBridge(origin, new int[]{6, 5, 6}, j -> {
            try {
                Path p = "revise".equals(j.get("kind").getAsString()) ? VoxelGameTests.structureFile(v2, UNKNOWN) : VoxelGameTests.structureFile(v1, null);
                temp.add(p);
                return p;
            } catch (Exception e) {
                throw new RuntimeException(e);
            }
        });

        ServerPlayer p = h.makeMockServerPlayerInLevel();
        // GameTestServer hands out op level 0: add the entry directly (designing needs the configured level)
        server.getPlayerList().getOps().add(new ServerOpListEntry(p.getGameProfile(), 4, false));
        p.getInventory().clearContent();
        ItemStack wand = new ItemStack(ModRegistry.SURVEY_WAND.get());
        wand.set(ModRegistry.SELECTION.get(), new ModRegistry.Selection(Optional.of(a), Optional.of(b)));
        p.setItemInHand(InteractionHand.MAIN_HAND, wand);
        p.getInventory().add(new ItemStack(ModRegistry.BLANK_BLUEPRINT.get()));
        boolean pays = !p.getAbilities().instabuild;
        BridgeManager.get().useForTest(bridge);

        AtomicReference<DesignJobs.Rec> first = new AtomicReference<>(), second = new AtomicReference<>();
        AtomicReference<String> v1Id = new AtomicReference<>();
        BlockPos machine = new BlockPos(7, 1, 7), chest = new BlockPos(6, 1, 7);
        BlockPos moved = o.offset(0, 0, 1); // the player nudged the held blueprint one block south before upgrading

        h.startSequence()
                // 1. "Scan and design" on the New design page
                .thenExecute(() -> ServerNet.startDesign(p, "a tiny stone hut"))
                .thenWaitUntil(() -> {
                    List<DesignJobs.Rec> mine = DesignJobs.of(server, p.getUUID());
                    h.assertTrue(!mine.isEmpty(), "job recorded");
                    DesignJobs.Rec r = mine.get(mine.size() - 1);
                    h.assertTrue("done".equals(r.status) && r.blueprint != null, "design job " + r.status + " / " + r.error);
                    first.set(r);
                })
                .thenExecute(() -> {
                    JsonObject sent = bridge.submitted.get(0);
                    h.assertTrue("design".equals(sent.get("kind").getAsString()), "design submitted");
                    h.assertTrue(Files.exists(Path.of(sent.get("scan").getAsString())), "scan file handed to the bridge");
                    if (pays) h.assertTrue(p.getInventory().countItem(ModRegistry.BLANK_BLUEPRINT.get()) == 0, "blank blueprint consumed");
                    Blueprint got = BlueprintStore.get(server).get(first.get().blueprint);
                    h.assertTrue(got.origin.equals(o) && got.size.equals(size), "blueprint box = selection: " + got.origin + " " + got.size);
                    // 2. "Take blueprint"
                    ServerNet.jobAction(p, first.get().id, "take", "");
                    ItemStack bp = find(p, first.get().blueprint);
                    h.assertTrue(!bp.isEmpty(), "blueprint item given");
                    p.setItemInHand(InteractionHand.MAIN_HAND, bp.copy());
                    bp.setCount(0);
                    v1Id.set(first.get().blueprint);
                    // 3. revise from the job (Overview tab), with the blueprint in hand: the job must not get lost
                    ServerNet.jobAction(p, first.get().id, "revise", "add a second plank");
                })
                .thenWaitUntil(() -> {
                    DesignJobs.Rec r = DesignJobs.of(server, p.getUUID()).stream().filter(x -> first.get().id.equals(x.parent)).findFirst().orElse(null);
                    h.assertTrue(r != null, "revision job recorded under the player");
                    h.assertTrue("done".equals(r.status) && r.blueprint != null, "revision " + r.status + " / " + r.error);
                    second.set(r);
                })
                .thenExecute(() -> {
                    // 4. the screen's job list shows both, the revision marked as one
                    List<Payloads.JobInfo> list = ServerNet.jobsFor(p);
                    Payloads.JobInfo rev = list.stream().filter(j -> j.id().equals(second.get().id)).findFirst().orElse(null);
                    h.assertTrue(list.stream().anyMatch(j -> j.id().equals(first.get().id)), "design still listed");
                    h.assertTrue(rev != null && rev.revision() && rev.parent().equals(first.get().id), "revision listed and marked: " + rev);
                    h.assertTrue(rev.blueprint().equals(second.get().blueprint), "revision has its blueprint");
                    Blueprint r2 = BlueprintStore.get(server).get(second.get().blueprint);
                    h.assertTrue(r2.unknownCells() == 1 && r2.unknown.containsKey(UNKNOWN), "unknown block skipped and reported: " + r2.unknown);
                    h.assertTrue(r2.blocks.stream().noneMatch(e -> e.pos().equals(new BlockPos(5, 0, 5))), "unknown cell is not a dig-out");
                    // 5. "Use this version in hand", after moving the held blueprint
                    ItemStack held = p.getMainHandItem();
                    held.set(ModRegistry.PLACEMENT.get(), held.get(ModRegistry.PLACEMENT.get()).withAnchor(moved));
                    ServerNet.blueprintAction(p, "upgrade", second.get().blueprint, "", "");
                    Placement pl = p.getMainHandItem().get(ModRegistry.PLACEMENT.get());
                    h.assertTrue(pl.id().equals(second.get().blueprint), "held blueprint is the revision");
                    h.assertTrue(pl.anchor().equals(moved), "position kept: " + pl.anchor());
                    // 6. builder with a stocked chest
                    h.setBlock(machine, ModRegistry.BUILDER.get());
                    h.setBlock(chest, Blocks.CHEST.defaultBlockState().setValue(ChestBlock.FACING, Direction.NORTH));
                    ChestBlockEntity c = (ChestBlockEntity) h.getBlockEntity(chest);
                    c.setItem(0, new ItemStack(Items.STONE, 4));
                    c.setItem(1, new ItemStack(Items.OAK_PLANKS, 2));
                    c.setItem(2, new ItemStack(Items.OAK_DOOR, 1));
                    BuilderBlockEntity be = (BuilderBlockEntity) h.getBlockEntity(machine);
                    be.toggleLink(h.absolutePos(chest));
                    be.items.setStackInSlot(0, p.getMainHandItem().copy());
                })
                .thenIdle(30)
                .thenExecute(() -> {
                    BuilderBlockEntity be = (BuilderBlockEntity) h.getBlockEntity(machine);
                    h.assertTrue(be.status == BuilderBlockEntity.Status.OFF && !be.enabled, "waits for Start, status " + be.status);
                    h.assertTrue(be.todo == 7, "7 paid cells left, got " + be.todo);
                    h.assertTrue(be.missingTotal() == 0, "chest covers everything: " + be.report);
                    h.assertBlockPresent(Blocks.AIR, new BlockPos(1, 1, 2));
                    be.setEnabled(true);
                })
                .thenWaitUntil(() -> {
                    BuilderBlockEntity be = (BuilderBlockEntity) h.getBlockEntity(machine);
                    h.assertTrue(be.status == BuilderBlockEntity.Status.DONE, "status " + be.status);
                })
                .thenExecute(() -> {
                    // the revision, at the moved position (local +0,+1,+1 from the selection corner)
                    for (int x = 1; x <= 2; x++)
                        for (int z = 1; z <= 2; z++) h.assertBlockPresent(Blocks.STONE, new BlockPos(x, 1, z + 1));
                    h.assertBlockPresent(Blocks.OAK_PLANKS, new BlockPos(1, 2, 2));
                    h.assertBlockPresent(Blocks.OAK_PLANKS, new BlockPos(2, 2, 2));
                    h.assertBlockProperty(new BlockPos(4, 1, 2), BlockStateProperties.DOUBLE_BLOCK_HALF, DoubleBlockHalf.LOWER);
                    h.assertBlockProperty(new BlockPos(4, 2, 2), BlockStateProperties.DOUBLE_BLOCK_HALF, DoubleBlockHalf.UPPER);
                    cleanup(p, temp);
                })
                .thenSucceed();
    }

    private static ItemStack find(ServerPlayer p, String blueprintId) {
        for (int i = 0; i < p.getInventory().getContainerSize(); i++) {
            ItemStack s = p.getInventory().getItem(i);
            Placement pl = s.get(ModRegistry.PLACEMENT.get());
            if (pl != null && pl.id().equals(blueprintId)) return s;
        }
        return ItemStack.EMPTY;
    }

    private static void cleanup(ServerPlayer p, List<Path> temp) {
        BridgeManager.get().useForTest(null);
        p.server.getPlayerList().getOps().remove(p.getGameProfile());
        p.server.getPlayerList().remove(p);
        for (Path t : temp) {
            try {
                Files.deleteIfExists(t);
            } catch (Exception ignored) {
            }
        }
    }

    private FlowGameTests() {}
}
