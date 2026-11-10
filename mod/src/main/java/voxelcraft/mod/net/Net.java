package voxelcraft.mod.net;

import net.neoforged.neoforge.network.event.RegisterPayloadHandlersEvent;
import net.neoforged.neoforge.network.registration.PayloadRegistrar;
import voxelcraft.mod.client.ClientNet;

/**
 * Network payloads (registered on the mod bus). Handlers run on the main thread (NeoForge default).
 * Clientbound handlers are lambdas so ClientNet (client-only classes) is never loaded on a dedicated server.
 */
public final class Net {
    public static void register(RegisterPayloadHandlersEvent e) {
        PayloadRegistrar r = e.registrar("1");
        r.playToServer(Payloads.SelectionEdit.TYPE, Payloads.SelectionEdit.CODEC, ServerNet::selectionEdit);
        r.playToServer(Payloads.StartDesign.TYPE, Payloads.StartDesign.CODEC, ServerNet::startDesign);
        r.playToServer(Payloads.JobAction.TYPE, Payloads.JobAction.CODEC, ServerNet::jobAction);
        r.playToServer(Payloads.RequestJobs.TYPE, Payloads.RequestJobs.CODEC, ServerNet::requestJobs);
        r.playToServer(Payloads.RequestBlueprint.TYPE, Payloads.RequestBlueprint.CODEC, ServerNet::requestBlueprint);
        r.playToServer(Payloads.SetPlacement.TYPE, Payloads.SetPlacement.CODEC, ServerNet::setPlacement);
        r.playToServer(Payloads.BlueprintAction.TYPE, Payloads.BlueprintAction.CODEC, ServerNet::blueprintAction);

        r.playToClient(Payloads.JobList.TYPE, Payloads.JobList.CODEC, (m, c) -> ClientNet.jobList(m));
        r.playToClient(Payloads.ImageData.TYPE, Payloads.ImageData.CODEC, (m, c) -> ClientNet.image(m));
        r.playToClient(Payloads.BlueprintData.TYPE, Payloads.BlueprintData.CODEC, (m, c) -> ClientNet.blueprint(m));
        r.playToClient(Payloads.BlueprintChanged.TYPE, Payloads.BlueprintChanged.CODEC, (m, c) -> ClientNet.changed(m));
    }

    private Net() {}
}
