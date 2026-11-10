package voxelcraft.mod.item;

import net.minecraft.ChatFormatting;
import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.InteractionResult;
import net.minecraft.world.InteractionResultHolder;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.TooltipFlag;
import net.minecraft.world.item.context.UseOnContext;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import net.neoforged.neoforge.capabilities.Capabilities;
import voxelcraft.mod.Config;
import voxelcraft.mod.ModRegistry;
import voxelcraft.mod.block.BuilderBlockEntity;

import java.util.List;
import java.util.Optional;

/**
 * Survey wand (WorldEdit-style selection): left click = corner A, right click = corner B (both work at range,
 * handled client-side and sent as SelectionEdit); Ctrl+scroll pushes/pulls the face you look at;
 * Shift+right click opens the design screen. Shift+right click a builder machine starts linking containers to it:
 * then Shift+right click chests (any block with an item handler) to toggle them, Shift+right click air to finish.
 */
public class SurveyWandItem extends Item {
    public SurveyWandItem(Properties p) { super(p); }

    @Override
    public boolean canAttackBlock(BlockState state, Level level, BlockPos pos, Player player) { return false; }

    public static ModRegistry.Selection selection(ItemStack st) {
        ModRegistry.Selection s = st.get(ModRegistry.SELECTION.get());
        return s == null ? ModRegistry.Selection.EMPTY : s;
    }

    public static BoundingBox box(ModRegistry.Selection s) {
        return s.complete() ? BoundingBox.fromCorners(s.a().get(), s.b().get()) : null;
    }

    @Override
    public InteractionResult useOn(UseOnContext ctx) {
        Player p = ctx.getPlayer();
        if (p == null || !p.isSecondaryUseActive()) return InteractionResult.PASS; // plain right click: client sets corner B
        Level level = ctx.getLevel();
        ItemStack st = ctx.getItemInHand();
        BlockPos pos = ctx.getClickedPos();
        BlockPos linking = st.get(ModRegistry.LINKING.get());
        if (level.getBlockEntity(pos) instanceof BuilderBlockEntity) {
            if (!level.isClientSide) {
                if (pos.equals(linking)) {
                    st.remove(ModRegistry.LINKING.get());
                    p.displayClientMessage(Component.translatable("voxelcraft.link.stop"), true);
                } else {
                    st.set(ModRegistry.LINKING.get(), pos.immutable());
                    p.displayClientMessage(Component.translatable("voxelcraft.link.start").withStyle(ChatFormatting.AQUA), true);
                }
            }
            return InteractionResult.sidedSuccess(level.isClientSide);
        }
        if (linking != null) {
            if (!level.isClientSide) toggleLink(level, p, linking, pos);
            return InteractionResult.sidedSuccess(level.isClientSide);
        }
        if (level.isClientSide) voxelcraft.mod.client.ClientHooks.openDesign();
        return InteractionResult.sidedSuccess(level.isClientSide);
    }

    private static void toggleLink(Level level, Player p, BlockPos builder, BlockPos target) {
        if (!(level.getBlockEntity(builder) instanceof BuilderBlockEntity be)) {
            p.displayClientMessage(Component.translatable("voxelcraft.link.lost").withStyle(ChatFormatting.RED), true);
            return;
        }
        BlockEntity t = level.getBlockEntity(target);
        if (t == null || level.getCapability(Capabilities.ItemHandler.BLOCK, target, null) == null) {
            p.displayClientMessage(Component.translatable("voxelcraft.link.not_container").withStyle(ChatFormatting.RED), true);
            return;
        }
        if (!target.closerThan(builder, Config.LINK_RADIUS.get() + 0.5)) {
            p.displayClientMessage(Component.translatable("voxelcraft.link.too_far", Config.LINK_RADIUS.get()).withStyle(ChatFormatting.RED), true);
            return;
        }
        boolean on = be.toggleLink(target.immutable());
        p.displayClientMessage(Component.translatable(on ? "voxelcraft.link.added" : "voxelcraft.link.removed", be.links().size()), true);
    }

    @Override
    public InteractionResultHolder<ItemStack> use(Level level, Player p, InteractionHand hand) {
        ItemStack st = p.getItemInHand(hand);
        if (!p.isSecondaryUseActive()) return InteractionResultHolder.pass(st);
        if (st.has(ModRegistry.LINKING.get())) {
            if (!level.isClientSide) {
                st.remove(ModRegistry.LINKING.get());
                p.displayClientMessage(Component.translatable("voxelcraft.link.stop"), true);
            }
        } else if (level.isClientSide) voxelcraft.mod.client.ClientHooks.openDesign();
        return InteractionResultHolder.sidedSuccess(st, level.isClientSide);
    }

    @Override
    public void appendHoverText(ItemStack st, TooltipContext ctx, List<Component> out, TooltipFlag flag) {
        BoundingBox b = box(selection(st));
        if (b != null) out.add(Component.translatable("voxelcraft.wand.size", b.getXSpan(), b.getYSpan(), b.getZSpan()).withStyle(ChatFormatting.GRAY));
        Optional.ofNullable(st.get(ModRegistry.LINKING.get())).ifPresent(l -> out.add(Component.translatable("voxelcraft.wand.linking", l.toShortString()).withStyle(ChatFormatting.AQUA)));
        out.add(Component.translatable("voxelcraft.wand.help1").withStyle(ChatFormatting.DARK_GRAY));
        out.add(Component.translatable("voxelcraft.wand.help2").withStyle(ChatFormatting.DARK_GRAY));
        out.add(Component.translatable("voxelcraft.wand.help3").withStyle(ChatFormatting.DARK_GRAY));
    }
}
