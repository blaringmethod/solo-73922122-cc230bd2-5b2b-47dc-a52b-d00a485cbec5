import type { SeamInput, FrameRect, SolverInput } from './solver';

/** 一条布边的身份：布片编号 + 该布片原朝向（0 上 1 右 2 下 3 左，顺时针）。 */
export type EdgeId = string; // `p{pieceId 两位}e{localSide}`

/** 布边对登记：压线朝向倒向的那条布边。 */
export interface EdgeFixedReg {
  towardEdge: EdgeId;
}

export interface AppState {
  rows: number;
  cols: number;
  /** 各布片原层数，按布片编号 pieceId 索引；试摆换位/转向时原层数随布片走。 */
  baseLayers: number[];
  /** 原位登记：按网格缝 id 的缝份层数（初始摆位时与“原布边对”一一对应，兼容旧数据/旧测试）。 */
  seamAllowances: Record<number, number>;
  /** 原位登记：按网格缝 id 的已压线朝向。 */
  seamFixed: Record<number, 'a' | 'b' | null>;
  normalLimit: number; // 普通压脚层数上限
  frame: FrameRect | null; // 放宽框（按棋盘格位矩形，与布片摆位无关）
  /** 是否处于试摆模式：此模式下行列锁定，可对调布片、单片顺时针转向。 */
  trial: boolean;
  /** pieceId -> 所在网格格位 cellIndex（r*cols+c）。初始为 p 号布片在 p 格。 */
  piecePos: number[];
  /** pieceId -> 相对原朝向顺时针转过的 90° 次数（0..3）；朝向跟着布片走。 */
  pieceRot: number[];
  /** 相接布边对 key -> 最后一次登记的缝份层数。 */
  edgeAllowance: Record<string, number>;
  /** 相接布边对 key -> 已压线登记（含倒向哪条边）。 */
  edgeFixed: Record<string, EdgeFixedReg>;
}

export const MAX_DIM = 4;
export const MIN_DIM = 1;
export const DEFAULT_BASE = 2;
export const DEFAULT_ALLOWANCE = 1;
export const DEFAULT_LIMIT = 3;

// 网格侧编号（顺时针）：0 北/上，1 东/右，2 南/下，3 西/左。
export const GRID_SIDE_N = 0;
export const GRID_SIDE_E = 1;
export const GRID_SIDE_S = 2;
export const GRID_SIDE_W = 3;

export function cellIndex(rows: number, cols: number, r: number, c: number): number {
  void rows;
  return r * cols + c;
}

/** 布片某条局部布边的稳定标识（局部边随布片转向，不随棋盘侧变化）。 */
export function edgeKey(pieceId: number, localSide: number): EdgeId {
  const side = ((localSide % 4) + 4) % 4;
  return `p${String(pieceId).padStart(2, '0')}e${side}`;
}

/** 两条相接布边的无序对 key：同一对布边无论谁在 a 侧都得到同一 key。 */
export function edgePairKey(edgeA: EdgeId, edgeB: EdgeId): string {
  return edgeA < edgeB ? `${edgeA}|${edgeB}` : `${edgeB}|${edgeA}`;
}

/**
 * 布片顺时针转 rot 个 90° 后，落在网格侧 gridSide 上的是哪条局部边。
 * 转向关系：gridSide = (localSide + rot) mod 4，故反解 localSide = (gridSide - rot) mod 4。
 */
export function localEdgeForGridSide(gridSide: number, rot: number): number {
  return (((gridSide - rot) % 4) + 4) % 4;
}

/** cellIndex -> 当前占据该格的布片编号（对异常空缺做恒等兜底）。 */
export function buildOccupant(
  state: Pick<AppState, 'rows' | 'cols' | 'piecePos'>,
): number[] {
  const n = state.rows * state.cols;
  const occupant = new Array<number>(n).fill(-1);
  for (let piece = 0; piece < n; piece++) {
    const cell = state.piecePos[piece] ?? piece;
    if (cell >= 0 && cell < n) occupant[cell] = piece;
  }
  for (let cell = 0; cell < n; cell++) {
    if (occupant[cell] === -1) occupant[cell] = cell;
  }
  return occupant;
}

/** 是否仍为“初始原位 + 零转向”摆位；此时网格缝 id 与原布边对一一对应。 */
export function isInitialPlacement(state: AppState): boolean {
  const n = state.rows * state.cols;
  return (
    state.piecePos.length === n &&
    state.pieceRot.length === n &&
    state.piecePos.every((cell, piece) => cell === piece) &&
    state.pieceRot.every((rot) => rot === 0)
  );
}

/**
 * 生成网格的全部内部缝份（几何与编号规则不变）。
 * 水平缝（上下相邻）：a = 上方布片格，b = 下方布片格，id = H(r,c)
 * 竖直缝（左右相邻）：a = 左方布片格，b = 右方布片格，id = V(r,c)
 * id 规则：水平缝 base 0..；竖直缝接在后面，保证随行列变化仍稳定可辨识。
 */
export function buildSeams(rows: number, cols: number): SeamInput[] {
  const hCount = (rows - 1) * cols;
  const seams: SeamInput[] = [];
  // 水平缝：位于第 r 与 r+1 行之间，r = 0..rows-2
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols; c++) {
      const id = r * cols + c;
      seams.push({
        id,
        a: cellIndex(rows, cols, r, c),
        b: cellIndex(rows, cols, r + 1, c),
        allowance: DEFAULT_ALLOWANCE,
        fixedDir: null,
      });
    }
  }
  // 竖直缝：位于第 c 与 c+1 列之间
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const id = hCount + r * (cols - 1) + c;
      seams.push({
        id,
        a: cellIndex(rows, cols, r, c),
        b: cellIndex(rows, cols, r, c + 1),
        allowance: DEFAULT_ALLOWANCE,
        fixedDir: null,
      });
    }
  }
  return seams;
}

export function isHorizontalSeam(id: number, rows: number, cols: number): boolean {
  return id < (rows - 1) * cols;
}

/** 缝份在棋盘坐标中的几何位置（百分比，相对棋盘）。 */
export function seamGeometry(
  id: number,
  rows: number,
  cols: number,
): { horizontal: boolean; row: number; col: number } {
  const hCount = (rows - 1) * cols;
  if (id < hCount) {
    const r = Math.floor(id / cols);
    const c = id % cols;
    return { horizontal: true, row: r + 1, col: c }; // 边界线位于第 r+1 行网格线
  }
  const local = id - hCount;
  const vCols = cols - 1;
  const r = Math.floor(local / vCols);
  const c = local % vCols;
  return { horizontal: false, row: r, col: c + 1 };
}

/**
 * 一条当前网格缝在试摆后的完整视图：
 * 把网格缝两侧的格位/布片/物理布边全部解析出来，并按“相接布边对”取回登记。
 */
export interface SeamView {
  id: number;
  horizontal: boolean;
  row: number;
  col: number;
  aCell: number; // 网格 a 侧格位（水平缝为上格，竖直缝为左格）
  bCell: number; // 网格 b 侧格位（下格/右格）
  aPiece: number; // a 侧当前布片编号（0 基，展示时 +1）
  bPiece: number;
  aEdge: EdgeId; // a 侧相接的物理布边
  bEdge: EdgeId; // b 侧相接的物理布边
  pairKey: string; // 两条布边的无序对 key（层数/压线登记都记在它上面）
  allowance: number; // 当前相接布边对采用的缝份层数
  fixedDir: 'a' | 'b' | null; // 压线朝向，换算回相对当前网格 a/b 侧
  pressed: boolean; // 当前缝是否带已压线登记
}

export function buildSeamViews(state: AppState): SeamView[] {
  const occupant = buildOccupant(state);
  const initial = isInitialPlacement(state);
  return buildSeams(state.rows, state.cols).map((s) => {
    const geo = seamGeometry(s.id, state.rows, state.cols);
    const aCell = s.a;
    const bCell = s.b;
    const aPiece = occupant[aCell] ?? aCell;
    const bPiece = occupant[bCell] ?? bCell;
    const aRot = state.pieceRot[aPiece] ?? 0;
    const bRot = state.pieceRot[bPiece] ?? 0;

    // 缝两侧各自贴着缝的那条网格边：
    // 水平缝 a 在上 -> a 用网格下边(S)，b 在下 -> b 用网格上边(N)；
    // 竖直缝 a 在左 -> a 用网格右边(E)，b 在右 -> b 用网格左边(W)。
    const aGridSide = geo.horizontal ? GRID_SIDE_S : GRID_SIDE_E;
    const bGridSide = geo.horizontal ? GRID_SIDE_N : GRID_SIDE_W;
    const aEdge = edgeKey(aPiece, localEdgeForGridSide(aGridSide, aRot));
    const bEdge = edgeKey(bPiece, localEdgeForGridSide(bGridSide, bRot));
    const pairKey = edgePairKey(aEdge, bEdge);

    // 层数记忆：布边对登记优先；新布边对第一次相接用默认层数。
    // 初始摆位下再回退到旧的按网格缝 id 登记（旧版本数据/直接改 state 的测试）。
    const registeredAllowance = state.edgeAllowance[pairKey];
    const legacyAllowance = state.seamAllowances[s.id];
    const allowance =
      registeredAllowance !== undefined
        ? registeredAllowance
        : initial && legacyAllowance !== undefined
          ? legacyAllowance
          : DEFAULT_ALLOWANCE;

    // 压线登记同样挂在布边对上；把“倒向某条边”换算成求解器使用的 a/b 极性。
    let fixedDir: 'a' | 'b' | null = null;
    const fixedReg = state.edgeFixed[pairKey];
    if (fixedReg) {
      if (fixedReg.towardEdge === aEdge) fixedDir = 'a';
      else if (fixedReg.towardEdge === bEdge) fixedDir = 'b';
    } else if (initial && state.seamFixed[s.id]) {
      fixedDir = state.seamFixed[s.id] ?? null;
    }

    return {
      id: s.id,
      horizontal: geo.horizontal,
      row: geo.row,
      col: geo.col,
      aCell,
      bCell,
      aPiece,
      bPiece,
      aEdge,
      bEdge,
      pairKey,
      allowance,
      fixedDir,
      pressed: fixedDir !== null,
    };
  });
}

export function createInitialState(rows = 2, cols = 2): AppState {
  const seams = buildSeams(rows, cols);
  const allowances: Record<number, number> = {};
  const fixed: Record<number, 'a' | 'b' | null> = {};
  for (const s of seams) {
    allowances[s.id] = s.allowance;
    fixed[s.id] = null;
  }
  const n = rows * cols;
  return {
    rows,
    cols,
    baseLayers: new Array(n).fill(DEFAULT_BASE),
    seamAllowances: allowances,
    seamFixed: fixed,
    normalLimit: DEFAULT_LIMIT,
    frame: null,
    trial: false,
    piecePos: Array.from({ length: n }, (_, piece) => piece),
    pieceRot: new Array(n).fill(0),
    edgeAllowance: {},
    edgeFixed: {},
  };
}

/** 调整行列数：保留仍存在的布片/缝份数据，新增项给默认值。框选裁剪到新范围。
 *  行列变化会重置试摆摆位（试摆模式下行列本就锁定，正常 UI 不会走到这里）。 */
export function resizeState(state: AppState, rows: number, cols: number): AppState {
  const newSeams = buildSeams(rows, cols);
  const allowances: Record<number, number> = {};
  const fixed: Record<number, 'a' | 'b' | null> = {};
  for (const s of newSeams) {
    allowances[s.id] = state.seamAllowances[s.id] ?? DEFAULT_ALLOWANCE;
    fixed[s.id] = state.seamFixed[s.id] ?? null;
  }
  const baseLayers: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const oldIdx = r < state.rows && c < state.cols ? r * state.cols + c : -1;
      baseLayers.push(oldIdx >= 0 ? state.baseLayers[oldIdx] : DEFAULT_BASE);
    }
  }
  let frame = state.frame;
  if (frame) {
    const r0 = Math.min(frame.r0, rows - 1);
    const c0 = Math.min(frame.c0, cols - 1);
    const r1 = Math.min(frame.r1, rows - 1);
    const c1 = Math.min(frame.c1, cols - 1);
    frame = r0 <= r1 && c0 <= c1 ? { r0, c0, r1, c1 } : null;
  }
  const n = rows * cols;
  return {
    rows,
    cols,
    baseLayers,
    seamAllowances: allowances,
    seamFixed: fixed,
    normalLimit: state.normalLimit,
    frame,
    trial: false,
    piecePos: Array.from({ length: n }, (_, piece) => piece),
    pieceRot: new Array(n).fill(0),
    edgeAllowance: { ...state.edgeAllowance },
    edgeFixed: { ...state.edgeFixed },
  };
}

/**
 * 组装求解器输入：按试摆后“眼下相接的布边”生成缝份，
 * 布片原层数按当前格位上的布片取值（原层数随布片走）。
 */
export function toSolverInput(state: AppState): SolverInput {
  const views = buildSeamViews(state);
  const occupant = buildOccupant(state);
  const n = state.rows * state.cols;
  const baseLayers = new Array<number>(n);
  for (let cell = 0; cell < n; cell++) {
    const piece = occupant[cell] ?? cell;
    baseLayers[cell] = state.baseLayers[piece] ?? DEFAULT_BASE;
  }
  const seams: SeamInput[] = views.map((v) => ({
    id: v.id,
    a: v.aCell,
    b: v.bCell,
    allowance: v.allowance,
    fixedDir: v.fixedDir,
  }));
  return {
    rows: state.rows,
    cols: state.cols,
    baseLayers,
    seams,
    normalLimit: state.normalLimit,
    frame: state.frame,
  };
}

export function normalizeInt(raw: string, fallback: number): number {
  const n = Number.parseInt(raw, 10);
  if (Number.isNaN(n) || n < 0) return fallback;
  return n;
}
