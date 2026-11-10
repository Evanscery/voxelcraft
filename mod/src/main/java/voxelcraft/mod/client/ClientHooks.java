package voxelcraft.mod.client;

import net.minecraft.client.Minecraft;

/** Entry points called from common code, only ever on the client (keeps client classes off the server). */
public final class ClientHooks {
    public static void openDesign() { Minecraft.getInstance().setScreen(new DesignScreen()); }

    public static void openBlueprint() { Minecraft.getInstance().setScreen(new BlueprintScreen()); }

    private ClientHooks() {}
}
