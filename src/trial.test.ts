import { describe, it, expect } from 'vitest';
import { solve } from './solver';
import {
  createInitialState,
  toSolverInput,
  buildSeamViews,
  buildOccupant,
  edgeKey,
  edgePairKey,
  localEdgeForGridSide,
  GRID_SIDE_N,
  GRID_SIDE_E,
  GRID_SIDE_S,
  GRID_SIDE_W,
  DEFAULT_ALLOWANCE,
  type AppState,
} from './model';
import {
  attemptSwap,
  attemptRotate,
  registerSeamAllowance,
  registerSeamFixed,
  findBlockingSeams,
} from './trial';

/** 取某条网格缝当前的缝视图。 */
function viewOf(state: AppState, seamId: number) {
  const v = buildSeamViews(state).find((x) => x.id === seamId);
  if (!v) throw new Error(`seam ${seamId} missing`);
  return v;
}

describe('布边身份与朝向换算', () => {
  it('edgeKey 稳定且两位补零，pairKey 无序', () => {
    expect(edgeKey(0, 2)).toBe('p00e2');
    expect(edgeKey(12, 0)).toBe('p12e0');
    const a = edgeKey(0, 1);
    const b = edgeKey(1, 3);
    expect(edgePairKey(a, b)).toBe(edgePairKey(b, a));
    expect(edgePairKey(a, b)).toBe('p00e1|p01e3');
  });

  it('顺时针转向后局部边与网格侧的映射正确', () => {
    // 未转向：网格侧就是局部边
    expect(localEdgeForGridSide(GRID_SIDE_N, 0)).toBe(0);
    expect(localEdgeForGridSide(GRID_SIDE_E, 0)).toBe(1);
    expect(localEdgeForGridSide(GRID_SIDE_S, 0)).toBe(2);
    expect(localEdgeForGridSide(GRID_SIDE_W, 0)).toBe(3);
    // 片顺时针转 90°：原上边(N=0)转到网格右边(E)
    expect(localEdgeForGridSide(GRID_SIDE_E, 1)).toBe(0);
    // 反推：网格下边(S=2)上现在是原右边(E=1)
    expect(localEdgeForGridSide(GRID_SIDE_S, 1)).toBe(1);
    // 转 180°：网格上边对应原下边
    expect(localEdgeForGridSide(GRID_SIDE_N, 2)).toBe(2);
    // 转 270°：网格右边对应原下边
    expect(localEdgeForGridSide(GRID_SIDE_E, 3)).toBe(2);
    // 转 4 次回到原位
    expect(localEdgeForGridSide(GRID_SIDE_E, 4)).toBe(1);
  });

  it('初始 2×2 的四条缝解析到原始布边对', () => {
    const state = createInitialState(2, 2);
    const views = buildSeamViews(state);
    expect(views).toHaveLength(4);
    // 缝 1（id0）：左列水平缝，片1 下边(p00e2) ↔ 片3 上边(p02e0)
    expect(viewOf(state, 0).pairKey).toBe(edgePairKey('p00e2', 'p02e0'));
    // 缝 2（id1）：右列水平缝，片2 下边(p01e2) ↔ 片4 上边(p03e0)
    expect(viewOf(state, 1).pairKey).toBe(edgePairKey('p01e2', 'p03e0'));
    // 缝 3（id2）：顶行竖直缝，片1 右边(p00e1) ↔ 片2 左边(p01e3)
    expect(viewOf(state, 2).pairKey).toBe(edgePairKey('p00e1', 'p01e3'));
    // 缝 4（id3）：底行竖直缝，片3 右边(p02e1) ↔ 片4 左边(p03e3)
    expect(viewOf(state, 3).pairKey).toBe(edgePairKey('p02e1', 'p03e3'));
    // 初始全部取默认层数
    for (const v of views) expect(v.allowance).toBe(DEFAULT_ALLOWANCE);
  });
});

describe('缝份层数按相接布边记忆', () => {
  it('新布边对第一次相接用默认层数，即使仍是原来的两片', () => {
    const state = createInitialState(2, 2);
    // 先在原边对上登记 4 层（缝 3：片1↔片2 的原始边）
    registerSeamAllowance(state, 2, 4);
    expect(viewOf(state, 2).allowance).toBe(4);

    // 把片1 顺时针转 90°：缝 3 处换成 片1 的原上边 与 片2 的原左边相接
    const rot = attemptRotate(state, 0);
    expect(rot.ok).toBe(true);
    const v = viewOf(state, 2);
    expect(v.aPiece).toBe(0);
    expect(v.bPiece).toBe(1); // 仍是原来的两片
    expect(v.pairKey).toBe(edgePairKey('p00e0', 'p01e3')); // 但布边对是新的
    expect(v.allowance).toBe(DEFAULT_ALLOWANCE); // 第一次相接 -> 默认
  });

  it('原量过的两条边重新相接时取回最后一次登记层数', () => {
    const state = createInitialState(2, 2);
    const originalPair = viewOf(state, 2).pairKey;

    // 原边对登记 4
    registerSeamAllowance(state, 2, 4);

    // 转一次：新边对登记 5（“最后一次登记”属于该新边对）
    expect(attemptRotate(state, 0).ok).toBe(true);
    const rotatedPair = viewOf(state, 2).pairKey;
    expect(rotatedPair).not.toBe(originalPair);
    registerSeamAllowance(state, 2, 5);
    expect(viewOf(state, 2).allowance).toBe(5);

    // 再转三次（共四次）回到原朝向：原边对恢复，取回 4
    for (let i = 0; i < 3; i++) expect(attemptRotate(state, 0).ok).toBe(true);
    expect(state.pieceRot[0]).toBe(0);
    const back = viewOf(state, 2);
    expect(back.pairKey).toBe(originalPair);
    expect(back.allowance).toBe(4);

    // 再转一次回到此前登记过 5 的边对，取回 5（末次登记）
    expect(attemptRotate(state, 0).ok).toBe(true);
    expect(viewOf(state, 2).pairKey).toBe(rotatedPair);
    expect(viewOf(state, 2).allowance).toBe(5);

    // 同一布边对再次登记 7，覆盖为最后一次
    registerSeamAllowance(state, 2, 7);
    expect(viewOf(state, 2).allowance).toBe(7);
    // 当前 rot=1，再转三次回到原朝向；原边对仍取回最早登记的 4
    for (let i = 0; i < 3; i++) expect(attemptRotate(state, 0).ok).toBe(true);
    expect(state.pieceRot[0]).toBe(0);
    expect(viewOf(state, 2).pairKey).toBe(originalPair);
    expect(viewOf(state, 2).allowance).toBe(4);
  });

  it('求解器按眼下布边对取层数，且原层数随布片走', () => {
    const state = createInitialState(2, 2);
    state.normalLimit = 10; // 重布片原层 7，放宽上限以聚焦布边/层数跟随
    state.baseLayers[0] = 7; // 片1 原层数 7（重布片）
    registerSeamAllowance(state, 2, 3); // 原缝3 边对 3 层
    // 对调片1 与片3（格位 0 与 2 交换）
    expect(attemptSwap(state, 0, 2).ok).toBe(true);
    const occupant = buildOccupant(state);
    expect(occupant[0]).toBe(2); // 左上格现在是片3
    expect(occupant[2]).toBe(0); // 左下格现在是片1

    const input = toSolverInput(state);
    // 求解器视角的每格原层数 = 当前布片的原层数
    expect(input.baseLayers[0]).toBe(2); // 片3 的原层数默认 2
    expect(input.baseLayers[2]).toBe(7); // 片1 的 7 层跟着到左下格
    // 缝1（id0，左列水平缝）现在是 片3(上) ↔ 片1(下)，边对已变，层数回默认
    const seam0 = input.seams.find((s) => s.id === 0)!;
    expect(seam0.a).toBe(0);
    expect(seam0.b).toBe(2);
    expect(seam0.allowance).toBe(DEFAULT_ALLOWANCE);
    // 缝3（id3，底行竖直缝 片3↔片4）不受对调影响？片3 移到左上后，
    // id3 位于底行( r=1 )，两侧是格2(片1)与格3(片4)；原缝3 登记在顶行 id2。
    const res = solve(input);
    expect(res.feasible).toBe(true);
    // 所有角标与采用上限自洽
    for (const corner of res.corners) {
      const cap = corner.inFrame ? (res.minInnerLimit ?? input.normalLimit) : input.normalLimit;
      expect(corner.value).toBeLessThanOrEqual(cap);
    }
  });
});

describe('压线拦截', () => {
  it('布片连着已压线缝时，换位/转向被拒并点名拦阻缝，状态原样', () => {
    const state = createInitialState(2, 2);
    // 在缝 1（id0：片1↔片3，左列水平缝）登记压线倒向 a（上侧片1）
    const reg = registerSeamFixed(state, 0, 'a');
    expect(reg?.pressed).toBe(true);
    expect(viewOf(state, 0).fixedDir).toBe('a');

    // 尝试把片1 顺时针转：被拦
    const rot = attemptRotate(state, 0);
    expect(rot.ok).toBe(false);
    if (!rot.ok) {
      expect(rot.blockers.map((v) => v.id)).toEqual([0]);
    }
    expect(state.pieceRot[0]).toBe(0); // 朝向未变

    // 尝试对调片1 与片2：片1 连着缝1，被拦
    const swap = attemptSwap(state, 0, 1);
    expect(swap.ok).toBe(false);
    if (!swap.ok) expect(swap.blockers.map((v) => v.id)).toEqual([0]);
    expect(state.piecePos[0]).toBe(0);
    expect(state.piecePos[1]).toBe(1);

    // 对调两片与压线缝无关的布（片2↔片4）允许
    const freeSwap = attemptSwap(state, 1, 3);
    expect(freeSwap.ok).toBe(true);
    expect(state.piecePos[1]).toBe(3);
    expect(state.piecePos[3]).toBe(1);

    // 片3 也是缝1 的另一侧，转向同样被拦
    const rot3 = attemptRotate(state, 2);
    expect(rot3.ok).toBe(false);
    if (!rot3.ok) expect(rot3.blockers.map((v) => v.id)).toEqual([0]);
    expect(state.pieceRot[2]).toBe(0);

    // findBlockingSeams 直接查询
    expect(findBlockingSeams(state, [0]).map((v) => v.id)).toEqual([0]);
    expect(findBlockingSeams(state, [1])).toEqual([]); // 片2 已移到格3，但它不连缝1
  });

  it('解除压线登记后操作恢复；布边对上的朝向登记可换算回求解器极性', () => {
    const state = createInitialState(2, 2);
    registerSeamFixed(state, 2, 'b'); // 缝3 倒向 b=右侧片2
    expect(viewOf(state, 2).fixedDir).toBe('b');

    // 片2 是缝3 的一侧，转向被拦
    expect(attemptRotate(state, 1).ok).toBe(false);

    // 解除登记后片2 可以转向
    registerSeamFixed(state, 2, null);
    expect(viewOf(state, 2).pressed).toBe(false);
    expect(attemptRotate(state, 1).ok).toBe(true);
    const res0 = solve(toSolverInput(state));
    expect(res0.feasible).toBe(true);

    // 直接构造“在转向后的新布边对上登记压线”的实况（登记本身发生在该摆位）：
    // 片2 已转 90°，缝3 的 b 侧相接边是 p01e2（原下边转到网格左侧）。
    const rotated = createInitialState(2, 2);
    rotated.pieceRot[1] = 1;
    const rv = viewOf(rotated, 2);
    expect(rv.bEdge).toBe('p01e2');
    rotated.edgeFixed[rv.pairKey] = { towardEdge: rv.bEdge };
    const mapped = viewOf(rotated, 2);
    expect(mapped.pressed).toBe(true);
    expect(mapped.fixedDir).toBe('b'); // 朝向记在 b 侧那条边上，极性正确还原
    const res = solve(toSolverInput(rotated));
    expect(res.feasible).toBe(true);
    expect(res.seams.find((s) => s.id === 2)!.dir).toBe('b');
    expect(res.seams.find((s) => s.id === 2)!.fixed).toBe(true);
    // 该缝连着片2，继续转动仍被拦截
    const blocked = attemptRotate(rotated, 1);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.blockers.map((v) => v.id)).toEqual([2]);
  });

  it('拦截不触碰框选与压脚上限', () => {
    const state = createInitialState(2, 2);
    state.frame = { r0: 0, c0: 0, r1: 1, c1: 0 };
    state.normalLimit = 5;
    registerSeamFixed(state, 0, 'a');
    const before = JSON.stringify({ frame: state.frame, limit: state.normalLimit, pos: state.piecePos, rot: state.pieceRot });
    expect(attemptSwap(state, 0, 1).ok).toBe(false);
    expect(attemptRotate(state, 0).ok).toBe(false);
    const after = JSON.stringify({ frame: state.frame, limit: state.normalLimit, pos: state.piecePos, rot: state.pieceRot });
    expect(after).toBe(before);
  });
});

describe('试摆后重算', () => {
  it('随机对调/转向序列下求解结果与当前布边实况自洽，框选保留', () => {
    const state = createInitialState(3, 3);
    state.frame = { r0: 1, c0: 1, r1: 2, c1: 2 };
    state.normalLimit = 4;
    let seed = 12345;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let step = 0; step < 40; step++) {
      if (rand() < 0.5) {
        const a = Math.floor(rand() * 9);
        let b = Math.floor(rand() * 9);
        if (b === a) b = (b + 1) % 9;
        attemptSwap(state, a, b); // 无压线，必成功
      } else {
        attemptRotate(state, Math.floor(rand() * 9));
      }
      const res = solve(toSolverInput(state));
      expect(res.feasible).toBe(true);
      expect(state.frame).toEqual({ r0: 1, c0: 1, r1: 2, c1: 2 });
      expect(state.normalLimit).toBe(4);
      for (const corner of res.corners) {
        const cap = corner.inFrame ? (res.minInnerLimit ?? 4) : 4;
        expect(corner.value).toBeLessThanOrEqual(cap);
      }
    }
  });
});
