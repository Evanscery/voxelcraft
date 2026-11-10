package voxelcraft.mod.client;

import voxelcraft.mod.net.Payloads;

import java.util.HashMap;
import java.util.Map;

/** Clientbound payload handlers (main thread). */
public final class ClientNet {
    private static final Map<String, Integer> LAST_ITER = new HashMap<>();

    public static void jobList(Payloads.JobList m) {
        for (Payloads.JobInfo j : m.jobs()) {
            Integer it = LAST_ITER.put(j.id(), j.iteration() * 100 + j.status().hashCode() % 100);
            if (it != null && it != j.iteration() * 100 + j.status().hashCode() % 100) ClientState.invalidateJobImage(j.id());
        }
        ClientState.jobs = m.jobs();
        ClientState.bridge = m.bridge();
        ClientState.jobsVersion++;
    }

    public static void image(Payloads.ImageData m) { ClientState.onImage(m); }

    public static void blueprint(Payloads.BlueprintData m) { ClientState.onBlueprint(m); }

    public static void changed(Payloads.BlueprintChanged m) { ClientState.onChanged(m); }

    private ClientNet() {}
}
