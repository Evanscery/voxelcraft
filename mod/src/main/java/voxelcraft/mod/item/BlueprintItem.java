package voxelcraft.mod.item;

import net.minecraft.ChatFormatting;
import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.InteractionResult;
import net.minecraft.world.InteractionResultHolder;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.TooltipFlag;
import net.minecraft.world.item.context.BlockPlaceContext;
import net.minecraft.world.item.context.UseOnContext;
import net.minecraft.world.level.Level;
import voxelcraft.mod.ModRegistry;
import voxelcraft.mod.block.BuilderBlockEntity;
import voxelcraft.mod.blueprint.Blueprint;
import voxelcraft.mod.blueprint.BlueprintStore;
import voxelcraft.mod.blueprint.Placement;

import java.util.List;

/**
 * A blueprint (Create-schematic style): held, it shows a ghost of the design at its placement.
 * Right click a block = move the design so its bottom centre sits there; Alt+scroll picks a tool
 * (move / up-down / rotate / mirror / layers), Ctrl+scroll applies it; Shift+right click opens the blueprint screen
 * (materials, material swap, AI revise, instant build in creative). Put it into a builder machine to build it.
 */
public class BlueprintItem extends Item {
    public BlueprintItem(Properties p) { super(p); }

    public static Placement placement(ItemStack st) { return st.get(ModRegistry.PLACEMENT.get()); }

    @Override
    public InteractionResult useOn(UseOnContext ctx) {
        Player p = ctx.getPlayer();
        Level level = ctx.getLevel();
        if (p == null) return InteractionResult.PASS;
        if (p.isSecondaryUseActive()) {
            if (level.getBlockEntity(ctx.getClickedPos()) instanceof BuilderBlockEntity) return InteractionResult.PASS;
            if (level.isClientSide) voxelcraft.mod.client.ClientHooks.openBlueprint();
            return InteractionResult.sidedSuccess(level.isClientSide);
        }
        if (level.getBlockEntity(ctx.getClickedPos()) instanceof BuilderBlockEntity) return InteractionResult.PASS;
        Placement pl = placement(ctx.getItemInHand());
        if (pl == null) return InteractionResult.PASS;
        if (!level.isClientSide) {
            Blueprint bp = BlueprintStore.get(((ServerLevel) level).getServer()).get(pl.id());
            if (bp == null) return InteractionResult.FAIL;
            BlockPlaceContext pc = new BlockPlaceContext(ctx);
            BlockPos target = pc.getClickedPos(); // the clicked block if replaceable, else the cell in front of the face
            ctx.getItemInHand().set(ModRegistry.PLACEMENT.get(), pl.withAnchor(target.subtract(Placement.pivot(bp))));
            p.displayClientMessage(Component.translatable("voxelcraft.blueprint.moved", target.toShortString()), true);
        }
        return InteractionResult.sidedSuccess(level.isClientSide);
    }

    @Override
    public InteractionResultHolder<ItemStack> use(Level level, Player p, InteractionHand hand) {
        ItemStack st = p.getItemInHand(hand);
        if (!p.isSecondaryUseActive()) return InteractionResultHolder.pass(st);
        if (level.isClientSide) voxelcraft.mod.client.ClientHooks.openBlueprint();
        return InteractionResultHolder.sidedSuccess(st, level.isClientSide);
    }

    @Override
    public void appendHoverText(ItemStack st, TooltipContext ctx, List<Component> out, TooltipFlag flag) {
        Placement pl = placement(st);
        if (pl == null) {
            out.add(Component.translatable("voxelcraft.blueprint.empty").withStyle(ChatFormatting.RED));
            return;
        }
        out.add(Component.literal(pl.id()).withStyle(ChatFormatting.DARK_GRAY));
        out.add(Component.translatable("voxelcraft.blueprint.at", pl.anchor().toShortString(), pl.rotation().getSerializedName(), pl.mirror().getSerializedName()).withStyle(ChatFormatting.GRAY));
        out.add(Component.translatable("voxelcraft.blueprint.help1").withStyle(ChatFormatting.DARK_GRAY));
        out.add(Component.translatable("voxelcraft.blueprint.help2").withStyle(ChatFormatting.DARK_GRAY));
    }
}
