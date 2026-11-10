package voxelcraft.mod;

import com.mojang.serialization.Codec;
import com.mojang.serialization.codecs.RecordCodecBuilder;
import io.netty.buffer.ByteBuf;
import net.minecraft.core.BlockPos;
import net.minecraft.core.component.DataComponentType;
import net.minecraft.core.registries.Registries;
import net.minecraft.network.chat.Component;
import net.minecraft.network.codec.ByteBufCodecs;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.world.inventory.MenuType;
import net.minecraft.world.item.BlockItem;
import net.minecraft.world.item.CreativeModeTab;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.Rarity;
import net.minecraft.world.level.block.SoundType;
import net.minecraft.world.level.block.entity.BlockEntityType;
import net.minecraft.world.level.block.state.BlockBehaviour;
import net.minecraft.world.level.material.MapColor;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.neoforge.common.extensions.IMenuTypeExtension;
import net.neoforged.neoforge.registries.DeferredBlock;
import net.neoforged.neoforge.registries.DeferredHolder;
import net.neoforged.neoforge.registries.DeferredItem;
import net.neoforged.neoforge.registries.DeferredRegister;
import voxelcraft.mod.block.BuilderBlock;
import voxelcraft.mod.block.BuilderBlockEntity;
import voxelcraft.mod.block.BuilderMenu;
import voxelcraft.mod.blueprint.Placement;
import voxelcraft.mod.item.BlueprintItem;
import voxelcraft.mod.item.SurveyWandItem;

import java.util.List;
import java.util.Optional;

public final class ModRegistry {
    /** Survey wand selection: two corners, either may be unset; plus linked containers for the builder. */
    public record Selection(Optional<BlockPos> a, Optional<BlockPos> b) {
        public static final Selection EMPTY = new Selection(Optional.empty(), Optional.empty());
        public static final Codec<Selection> CODEC = RecordCodecBuilder.create(i -> i.group(
                BlockPos.CODEC.optionalFieldOf("a").forGetter(Selection::a),
                BlockPos.CODEC.optionalFieldOf("b").forGetter(Selection::b)).apply(i, Selection::new));
        public static final StreamCodec<ByteBuf, Selection> STREAM_CODEC = StreamCodec.composite(
                ByteBufCodecs.optional(BlockPos.STREAM_CODEC), Selection::a,
                ByteBufCodecs.optional(BlockPos.STREAM_CODEC), Selection::b, Selection::new);

        public boolean complete() { return a.isPresent() && b.isPresent(); }
    }

    public static final DeferredRegister.DataComponents COMPONENTS = DeferredRegister.createDataComponents(Registries.DATA_COMPONENT_TYPE, VoxelCraft.MODID);
    public static final DeferredRegister.Items ITEMS = DeferredRegister.createItems(VoxelCraft.MODID);
    public static final DeferredRegister.Blocks BLOCKS = DeferredRegister.createBlocks(VoxelCraft.MODID);
    public static final DeferredRegister<BlockEntityType<?>> BLOCK_ENTITIES = DeferredRegister.create(Registries.BLOCK_ENTITY_TYPE, VoxelCraft.MODID);
    public static final DeferredRegister<MenuType<?>> MENUS = DeferredRegister.create(Registries.MENU, VoxelCraft.MODID);
    public static final DeferredRegister<CreativeModeTab> TABS = DeferredRegister.create(Registries.CREATIVE_MODE_TAB, VoxelCraft.MODID);

    public static final DeferredHolder<DataComponentType<?>, DataComponentType<Placement>> PLACEMENT = COMPONENTS.registerComponentType("placement",
            b -> b.persistent(Placement.CODEC).networkSynchronized(Placement.STREAM_CODEC));
    public static final DeferredHolder<DataComponentType<?>, DataComponentType<Selection>> SELECTION = COMPONENTS.registerComponentType("selection",
            b -> b.persistent(Selection.CODEC).networkSynchronized(Selection.STREAM_CODEC));
    /** Survey wand: builder machine it is currently linking containers to. */
    public static final DeferredHolder<DataComponentType<?>, DataComponentType<BlockPos>> LINKING = COMPONENTS.registerComponentType("linking",
            b -> b.persistent(BlockPos.CODEC).networkSynchronized(BlockPos.STREAM_CODEC));

    public static final DeferredBlock<BuilderBlock> BUILDER = BLOCKS.register("builder",
            () -> new BuilderBlock(BlockBehaviour.Properties.of().mapColor(MapColor.METAL).strength(3.5f).sound(SoundType.METAL).requiresCorrectToolForDrops()));
    public static final DeferredItem<BlockItem> BUILDER_ITEM = ITEMS.registerSimpleBlockItem(BUILDER);
    public static final DeferredItem<SurveyWandItem> SURVEY_WAND = ITEMS.register("survey_wand", () -> new SurveyWandItem(new Item.Properties().stacksTo(1)));
    public static final DeferredItem<BlueprintItem> BLUEPRINT = ITEMS.register("blueprint", () -> new BlueprintItem(new Item.Properties().stacksTo(1).rarity(Rarity.UNCOMMON)));
    public static final DeferredItem<Item> BLANK_BLUEPRINT = ITEMS.registerSimpleItem("blank_blueprint");

    @SuppressWarnings("DataFlowIssue")
    public static final DeferredHolder<BlockEntityType<?>, BlockEntityType<BuilderBlockEntity>> BUILDER_BE = BLOCK_ENTITIES.register("builder",
            () -> BlockEntityType.Builder.of(BuilderBlockEntity::new, BUILDER.get()).build(null));
    public static final DeferredHolder<MenuType<?>, MenuType<BuilderMenu>> BUILDER_MENU = MENUS.register("builder",
            () -> IMenuTypeExtension.create(BuilderMenu::new));

    public static final DeferredHolder<CreativeModeTab, CreativeModeTab> TAB = TABS.register("main", () -> CreativeModeTab.builder()
            .title(Component.translatable("itemGroup.voxelcraft"))
            .icon(() -> SURVEY_WAND.get().getDefaultInstance())
            .displayItems((p, out) -> List.of(SURVEY_WAND, BLANK_BLUEPRINT, BUILDER_ITEM).forEach(i -> out.accept(i.get())))
            .build());

    /** Hoppers, pipes and storage mods see the builder's 27-slot material buffer. */
    public static void registerCapabilities(net.neoforged.neoforge.capabilities.RegisterCapabilitiesEvent e) {
        e.registerBlockEntity(net.neoforged.neoforge.capabilities.Capabilities.ItemHandler.BLOCK, BUILDER_BE.get(), (be, side) -> be.new BufferView());
    }

    public static void register(IEventBus bus) {
        COMPONENTS.register(bus);
        BLOCKS.register(bus);
        ITEMS.register(bus);
        BLOCK_ENTITIES.register(bus);
        MENUS.register(bus);
        TABS.register(bus);
    }

    private ModRegistry() {}
}
