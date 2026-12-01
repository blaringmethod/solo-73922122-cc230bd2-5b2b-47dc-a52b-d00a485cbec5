// 试摆操作：对调两片布、单片顺时针转 90°，以及布边对登记的写入。
// 所有操作都是纯状态变更：被压线缝拦住时不改动任何状态，由调用方提示并高亮拦阻缝。

import {
  buildSeamViews,
  isInitialPlacement,
  type AppState,
  type SeamView,
} from './model';

export interface AllowedMove {
  ok: true;
}

export interface BlockedMove {
  ok: false;
  /** 拦住本次操作的当前已压线缝（网格缝视图，含编号与两侧布片）。 */
  blockers: SeamView[];
}

export type MoveResult = AllowedMove | BlockedMove;

/**
 * 找出移动指定布片时会撞上的已压线缝：
 * 当前棋盘上相接、且带压线登记的缝中，只要任一侧布片在移动集合内就算。
 */
export function findBlockingSeams(state: AppState, pieceIds: readonly number[]): SeamView[] {
  const moving = new Set(pieceIds);
  return buildSeamViews(state).filter(
    (view) => view.pressed && (moving.has(view.aPiece) || moving.has(view.bPiece)),
  );
}

/**
 * 对调两片布的格位。布片编号、朝向、原层数与布边身份都跟着布片走，
 * 这里只交换 piecePos；两片相同视为无操作。
 * 任一片连着已压线的缝时拒绝，返回拦阻缝，状态保持原样。
 */
export function attemptSwap(
  state: AppState,
  pieceA: number,
  pieceB: number,
): MoveResult {
  if (pieceA === pieceB) return { ok: true };
  const blockers = findBlockingSeams(state, [pieceA, pieceB]);
  if (blockers.length > 0) return { ok: false, blockers };
  const posA = state.piecePos[pieceA];
  const posB = state.piecePos[pieceB];
  state.piecePos[pieceA] = posB;
  state.piecePos[pieceB] = posA;
  return { ok: true };
}

/**
 * 把单片布顺时针转 90°（累计次数 +1，模 4）。
 * 该布片只要连着已压线的缝就拒绝，返回拦阻缝，朝向与登记原样保留。
 */
export function attemptRotate(state: AppState, pieceId: number): MoveResult {
  const blockers = findBlockingSeams(state, [pieceId]);
  if (blockers.length > 0) return { ok: false, blockers };
  state.pieceRot[pieceId] = (state.pieceRot[pieceId] + 1) % 4;
  return { ok: true };
}

/**
 * 登记某条网格缝“眼下相接的布边对”的缝份层数。
 * 同一布边对再次登记即覆盖为最后一次登记值；返回对应的缝视图。
 */
export function registerSeamAllowance(
  state: AppState,
  seamId: number,
  value: number,
): SeamView | null {
  const view = buildSeamViews(state).find((v) => v.id === seamId) ?? null;
  if (!view) return null;
  const layers = Math.max(0, Math.floor(value));
  state.edgeAllowance[view.pairKey] = layers;
  // 初始原位摆位下同步旧的按缝 id 记录，保持旧接口/旧测试一致。
  if (isInitialPlacement(state)) {
    state.seamAllowances[seamId] = layers;
  }
  return buildSeamViews(state).find((v) => v.id === seamId) ?? null;
}

/**
 * 登记或解除某条网格缝当前布边对的压线朝向。
 * dir='a'/'b' 相对当前网格缝的 a（上/左）/b（下/右）侧；null 为解除登记。
 */
export function registerSeamFixed(
  state: AppState,
  seamId: number,
  dir: 'a' | 'b' | null,
): SeamView | null {
  const view = buildSeamViews(state).find((v) => v.id === seamId) ?? null;
  if (!view) return null;
  if (dir === null) {
    delete state.edgeFixed[view.pairKey];
    if (isInitialPlacement(state)) {
      state.seamFixed[seamId] = null;
    }
  } else {
    // 朝向记在具体布边上：以后同一布边对重新相接时仍能还原极性。
    state.edgeFixed[view.pairKey] = {
      towardEdge: dir === 'a' ? view.aEdge : view.bEdge,
    };
    if (isInitialPlacement(state)) {
      state.seamFixed[seamId] = dir;
    }
  }
  return buildSeamViews(state).find((v) => v.id === seamId) ?? null;
}

/** 生成拦阻提示文案，点名每条拦住操作的缝及其两侧布片编号。 */
export function formatBlockMessage(blockers: SeamView[], action: string): string {
  const desc = blockers
    .map((v) => `缝 ${v.id + 1}（片 ${v.aPiece + 1} ↔ 片 ${v.bPiece + 1}）`)
    .join('、');
  return `「${action}」被已压线的缝拦住：${desc}。请先打开该缝的登记面板解除压线，再试摆；棋盘摆位与登记均原样保留。`;
}
