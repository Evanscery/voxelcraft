package voxelcraft.mod.block;

import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.world.entity.player.Inventory;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.inventory.AbstractContainerMenu;
import net.minecraft.world.inventory.Slot;
import net.minecraft.world.item.ItemStack;
import net.neoforged.neoforge.items.ItemStackHandler;
import net.neoforged.neoforge.items.SlotItemHandler;
import org.jetbrains.annotations.Nullable;
import voxelcraft.mod.ModRegistry;

/** Builder GUI: blueprint slot, 27 material slots, player inventory; buttons via clickMenuButton. */
public class BuilderMenu extends AbstractContainerMenu {
    public static final int BTN_POWER = 0, BTN_MODE = 1, BTN_RESTART = 2, BTN_CLEAR = 3;
    public final @Nullable BuilderBlockEntity be;
    private final int machineSlots;

    /** Client side (pos from the open packet). */
    public BuilderMenu(int id, Inventory inv, RegistryFriendlyByteBuf buf) {
        this(id, inv, inv.player.level().getBlockEntity(buf.readBlockPos()) instanceof BuilderBlockEntity b ? b : null);
    }

    public BuilderMenu(int id, Inventory inv, @Nullable BuilderBlockEntity be) {
        super(ModRegistry.BUILDER_MENU.get(), id);
        this.be = be;
        ItemStackHandler h = be != null ? be.items : new ItemStackHandler(1 + BuilderBlockEntity.BUFFER);
        addSlot(new SlotItemHandler(h, 0, 8, 20));
        for (int r = 0; r < 3; r++)
            for (int c = 0; c < 9; c++) addSlot(new SlotItemHandler(h, 1 + r * 9 + c, 8 + c * 18, 84 + r * 18));
        machineSlots = 1 + BuilderBlockEntity.BUFFER;
        for (int r = 0; r < 3; r++)
            for (int c = 0; c < 9; c++) addSlot(new Slot(inv, 9 + r * 9 + c, 8 + c * 18, 150 + r * 18));
        for (int c = 0; c < 9; c++) addSlot(new Slot(inv, c, 8 + c * 18, 208));
    }

    @Override
    public boolean clickMenuButton(Player p, int id) {
        if (be == null) return false;
        switch (id) {
            case BTN_POWER -> be.setEnabled(!be.enabled);
            case BTN_CLEAR -> be.setClearArea(!be.clearArea);
            case BTN_MODE -> be.pauseOnMissing = !be.pauseOnMissing;
            case BTN_RESTART -> be.restart();
            default -> { return false; }
        }
        be.setChanged();
        return true;
    }

    @Override
    public ItemStack quickMoveStack(Player p, int index) {
        Slot slot = slots.get(index);
        if (!slot.hasItem()) return ItemStack.EMPTY;
        ItemStack st = slot.getItem(), copy = st.copy();
        if (index < machineSlots) {
            if (!moveItemStackTo(st, machineSlots, slots.size(), true)) return ItemStack.EMPTY;
        } else if (st.is(ModRegistry.BLUEPRINT.get())) {
            if (!moveItemStackTo(st, 0, 1, false)) return ItemStack.EMPTY;
        } else if (!moveItemStackTo(st, 1, machineSlots, false)) return ItemStack.EMPTY;
        if (st.isEmpty()) slot.setByPlayer(ItemStack.EMPTY);
        else slot.setChanged();
        return copy;
    }

    @Override
    public boolean stillValid(Player p) { return be != null && be.stillValid(p); }
}
