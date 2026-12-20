// Each caption follows a real action in its chapter. An untimed first line
// gives the reader a moment to orient before any filters change.
export const guidance = {
  atlas: [
    '一个点代表一名学生，连线来自同学间的提名。',
    '展开 11 个班级，比较各班的关系网。',
    '放大班级 71，看清这 38 人之间的联系。',
    '学生 423 自评第 5 档，介数却排在第 10 档。',
  ],
  bridge: [
    '沿箭头走一遍，从 426 经 423 到 372。',
    '移除 423 后，426 和 439 与其余同学分开了。',
    '换成介数同为第 10 档的 413，再走一条路径。',
    '同为第 10 档，两次移除对全班的影响却不同。',
  ],
  flow: [
    '从左往右读，两条交叉流带代表判断方向反转。',
    '跟随蓝色变为橙色的 56 人，423 与 413 都在其中。',
    '要求两项各偏离至少两档，反转总数从 110 降到 49。',
    '把介数换成入度，发生反转的学生也会改变。',
    '回到这 56 人，看看第三项指标能否区分他们。',
  ],
  trace: [
    '每条轨迹都属于同一个人，零线上方为高估。',
    '沿着 423 的轨迹看，他低估了自己的入度。',
    '和 423 一样，413 低估了介数、高估了特征向量，但他也高估了入度。',
    '两项指标间的反转，无法概括第三项判断。',
    '切到全体，按反转组合分组，每个点只计一个人。',
  ],
  gaps: [
    '班级 71 的平均偏差为零，个人判断都准确吗？',
    '按实际档位重新排列，同一个人仍是同一个点。',
    '锁定实际第 1 档的 15 人，他们都高估了自己。',
    '保留这 15 人，改用介数，看看谁转为了低估。',
    '换到同一个班中的两个社区，对比平均偏差。',
    '换指标再看，两个社区的相对位置也会改变。',
  ],
  community: [
    '先看班级 5，有一部分跨社区邻居的学生中有多少人反转？',
    '再看班级 7，同样的分组呈现了不同的结果。',
    '留意班级 5 最右边一组的分母，这一组只有一人。',
    '两个班的末组都只有一人。比较比例时，也要看人数。',
  ],
};

export function timecode(seconds) {
  const two = value => String(Math.floor(value)).padStart(2, '0');
  return two(seconds / 60) + ':' + two(seconds % 60);
}

export function tourClock(chapters, index, elapsed) {
  let before = 0, total = 0;
  chapters.forEach(({ duration }, i) => {
    if (i < index) before += duration;
    total += duration;
  });
  return timecode(before + Math.max(0, Math.min(chapters[index].duration, elapsed))) + ' / ' + timecode(total);
}
