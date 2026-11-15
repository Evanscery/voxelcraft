import { describe, expect, it } from "vitest";
import { flowText } from "../src/flow.js";

describe("flowText", () => {
  it("keeps the fixed two-round flow by default", () => {
    const t = flowText(2, true);
    expect(t).toContain("没有第 3 次");
    expect(t).toContain("独立评论员");
  });
  it("describes a second critique round for three builds", () => {
    const t = flowText(3, true);
    expect(t).toContain("第 3 次 voxel_build");
    expect(t).toContain("还有一轮评审");
    expect(t).toContain("没有第 4 次");
    expect(flowText(3, false)).not.toContain("评审");
  });
});
