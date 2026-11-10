package voxelcraft.mod.block;

import com.mojang.serialization.MapCodec;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.InteractionResult;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.item.context.BlockPlaceContext;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.BaseEntityBlock;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.RenderShape;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.entity.BlockEntityTicker;
import net.minecraft.world.level.block.entity.BlockEntityType;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.StateDefinition;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.world.level.block.state.properties.BooleanProperty;
import net.minecraft.world.level.block.state.properties.DirectionProperty;
import net.minecraft.world.phys.BlockHitResult;
import org.jetbrains.annotations.Nullable;
import voxelcraft.mod.ModRegistry;

public class BuilderBlock extends BaseEntityBlock {
    public static final MapCodec<BuilderBlock> CODEC = simpleCodec(BuilderBlock::new);
    public static final DirectionProperty FACING = BlockStateProperties.HORIZONTAL_FACING;
    public static final BooleanProperty ACTIVE = BooleanProperty.create("active");

    public BuilderBlock(Properties p) {
        super(p);
        registerDefaultState(stateDefinition.any().setValue(FACING, Direction.NORTH).setValue(ACTIVE, false));
    }

    @Override protected MapCodec<? extends BaseEntityBlock> codec() { return CODEC; }
    @Override protected RenderShape getRenderShape(BlockState s) { return RenderShape.MODEL; }
    @Override public BlockEntity newBlockEntity(BlockPos pos, BlockState s) { return new BuilderBlockEntity(pos, s); }

    @Override
    protected void createBlockStateDefinition(StateDefinition.Builder<Block, BlockState> b) { b.add(FACING, ACTIVE); }

    @Override
    public BlockState getStateForPlacement(BlockPlaceContext ctx) {
        return defaultBlockState().setValue(FACING, ctx.getHorizontalDirection().getOpposite());
    }

    @Override
    public @Nullable <T extends BlockEntity> BlockEntityTicker<T> getTicker(Level level, BlockState s, BlockEntityType<T> type) {
        return level.isClientSide ? null : createTickerHelper(type, ModRegistry.BUILDER_BE.get(), BuilderBlockEntity::serverTick);
    }

    @Override
    protected InteractionResult useWithoutItem(BlockState s, Level level, BlockPos pos, Player p, BlockHitResult hit) {
        if (!level.isClientSide && level.getBlockEntity(pos) instanceof BuilderBlockEntity be && p instanceof ServerPlayer sp)
            sp.openMenu(be, be::writeMenu);
        return InteractionResult.sidedSuccess(level.isClientSide);
    }

    @Override
    protected void onRemove(BlockState s, Level level, BlockPos pos, BlockState ns, boolean moved) {
        if (!s.is(ns.getBlock()) && level.getBlockEntity(pos) instanceof BuilderBlockEntity be) {
            for (int i = 0; i < be.items.getSlots(); i++) Block.popResource(level, pos, be.items.getStackInSlot(i));
        }
        super.onRemove(s, level, pos, ns, moved);
    }

    @Override
    protected boolean hasAnalogOutputSignal(BlockState s) { return true; }

    /** Comparator: 15 when done, otherwise progress 0..14. */
    @Override
    protected int getAnalogOutputSignal(BlockState s, Level level, BlockPos pos) {
        if (!(level.getBlockEntity(pos) instanceof BuilderBlockEntity be) || be.total == 0) return 0;
        if (be.status == BuilderBlockEntity.Status.DONE) return 15;
        return Math.min(14, be.cursor * 14 / be.total);
    }
}
