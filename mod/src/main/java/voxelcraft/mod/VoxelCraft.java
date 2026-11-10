package voxelcraft.mod;

import com.mojang.logging.LogUtils;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.ModContainer;
import net.neoforged.fml.common.Mod;
import net.neoforged.fml.config.ModConfig;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.RegisterCommandsEvent;
import net.neoforged.neoforge.event.server.ServerStartedEvent;
import net.neoforged.neoforge.event.server.ServerStoppingEvent;
import org.slf4j.Logger;
import voxelcraft.mod.bridge.BridgeManager;
import voxelcraft.mod.command.VoxelCommands;
import voxelcraft.mod.design.DesignJobs;
import voxelcraft.mod.net.Net;
import voxelcraft.mod.server.Tasks;

@Mod(VoxelCraft.MODID)
public final class VoxelCraft {
    public static final String MODID = "voxelcraft";
    public static final Logger LOG = LogUtils.getLogger();

    public VoxelCraft(IEventBus modBus, ModContainer container) {
        container.registerConfig(ModConfig.Type.COMMON, Config.SPEC);
        ModRegistry.register(modBus);
        modBus.addListener(Net::register);
        modBus.addListener(ModRegistry::registerCapabilities);
        NeoForge.EVENT_BUS.register(Tasks.class);
        NeoForge.EVENT_BUS.register(DesignJobs.class);
        NeoForge.EVENT_BUS.addListener((RegisterCommandsEvent e) -> VoxelCommands.register(e.getDispatcher()));
        NeoForge.EVENT_BUS.addListener((ServerStartedEvent e) -> {
            if (Config.BRIDGE_AUTOSTART.get()) BridgeManager.get().start();
        });
        NeoForge.EVENT_BUS.addListener((ServerStoppingEvent e) -> BridgeManager.get().stop());
        voxelcraft.mod.net.ServerNet.init();
        if (net.neoforged.fml.loading.FMLEnvironment.dist.isClient()) voxelcraft.mod.client.ClientEvents.init(modBus);
    }
}
