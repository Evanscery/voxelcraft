/** voxel_start 的流程说明：N 次构建，前 N-1 次之后各有一轮自动评审 */
export function flowText(n: number, critique: boolean): string {
  const crit = critique ? "，服务端会自动请独立评论员看图并把意见附在结果里" : "";
  const edit = "（只用 Edit 改需要动的段落，不要用 Write 整份重写）";
  if (n <= 2) return `固定流程：第 1 次 voxel_build 是完整的初稿（一次写全所有构件，不要留到以后补）${crit}；第 2 次 voxel_build 按意见与 issues 修正${edit}；然后 voxel_finish。没有第 3 次。`;
  return `固定流程：第 1 次 voxel_build 是完整的初稿（一次写全所有构件，不要留到以后补）${crit}；第 2 次 voxel_build 按意见与 issues 修正${edit}${critique ? "，之后还有一轮评审" : ""}；第 3 次 voxel_build 再按意见修正；然后 voxel_finish。没有第 ${n + 1} 次。`;
}
