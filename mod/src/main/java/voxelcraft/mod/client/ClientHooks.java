package voxelcraft.mod.client;

/** Entry points called from common code, only ever on the client (keeps client classes off the server). */
public final class ClientHooks {
    /** Survey wand Shift+right click: the VoxelCraft screen on "New design". */
    public static void openDesign() { VoxelScreen.openFromWand(); }

    /** Blueprint Shift+right click: the same screen, on the job that made the held blueprint. */
    public static void openBlueprint() { VoxelScreen.openFromBlueprint(); }

    private ClientHooks() {}
}
