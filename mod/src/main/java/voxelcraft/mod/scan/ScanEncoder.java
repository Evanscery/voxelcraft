package voxelcraft.mod.scan;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.zip.GZIPOutputStream;

/**
 * voxelcraft-scan@1 writer (see docs/scan-format.md): dense volume in yzx order, run-length encoded as
 * varint pairs (runLength, paletteIndex), base64, whole JSON gzipped. palette[0] is always minecraft:air.
 */
public final class ScanEncoder {
    public record Entry(String state, List<String> tags, String color, String fluid) {}

    public static void writeVarint(ByteArrayOutputStream out, int n) {
        while ((n & ~0x7f) != 0) {
            out.write((n & 0x7f) | 0x80);
            n >>>= 7;
        }
        out.write(n);
    }

    /** Run-length + varint encode the palette indices. */
    public static byte[] rle(int[] idx) {
        ByteArrayOutputStream out = new ByteArrayOutputStream(Math.max(64, idx.length / 16));
        for (int i = 0; i < idx.length; ) {
            int j = i + 1;
            while (j < idx.length && idx[j] == idx[i]) j++;
            writeVarint(out, j - i);
            writeVarint(out, idx[i]);
            i = j;
        }
        return out.toByteArray();
    }

    public static JsonObject toJson(JsonObject meta, List<Entry> palette, int[] idx) {
        JsonObject root = new JsonObject();
        root.addProperty("format", "voxelcraft-scan@1");
        root.add("meta", meta);
        JsonArray pal = new JsonArray();
        for (Entry e : palette) {
            JsonObject o = new JsonObject();
            o.addProperty("state", e.state());
            if (e.tags() != null && !e.tags().isEmpty()) {
                JsonArray t = new JsonArray();
                e.tags().forEach(t::add);
                o.add("tags", t);
            }
            if (e.color() != null) o.addProperty("color", e.color());
            if (e.fluid() != null) o.addProperty("fluid", e.fluid());
            pal.add(o);
        }
        root.add("palette", pal);
        JsonObject blocks = new JsonObject();
        blocks.addProperty("encoding", "rle-varint");
        blocks.addProperty("order", "yzx");
        blocks.addProperty("data", Base64.getEncoder().encodeToString(rle(idx)));
        root.add("blocks", blocks);
        return root;
    }

    public static void writeGzip(JsonObject root, OutputStream out) throws IOException {
        try (GZIPOutputStream gz = new GZIPOutputStream(out)) {
            gz.write(root.toString().getBytes(StandardCharsets.UTF_8));
        }
    }

    private ScanEncoder() {}
}
