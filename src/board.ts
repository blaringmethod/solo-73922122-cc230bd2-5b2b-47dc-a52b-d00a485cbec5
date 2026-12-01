import type { SolverResult, CornerResult } from './solver';
import { buildSeams, seamGeometry, buildOccupant, buildSeamViews, type AppState } from './model';

export interface BoardUiState {
  /** 试摆模式：布片可点选（对调），单元格显示试摆交互样式。 */
  trial: boolean;
  /** 当前选中的布片编号（pieceId）。 */
  selectedPieceId: number | null;
  /** 需要高亮指出的拦阻缝网格 id 列表。 */
  blockedSeamIds: readonly number[];
}

export const DEFAULT_BOARD_UI: BoardUiState = {
  trial: false,
  selectedPieceId: null,
  blockedSeamIds: [],
};

export interface BoardCallbacks {
  onFrameDrag: (r0: number, c0: number, r1: number, c1: number) => void;
  onSeamClick: (seamId: number) => void;
  /** 试摆模式下点击某片布（用于选中/再点另一片对调）。 */
  onPieceTap?: (pieceId: number, cell: number) => void;
}

const CELL = 128; // 每格像素
const PAD = 26; // 角标留白

export function renderBoard(
  mount: HTMLElement,
  state: AppState,
  result: SolverResult,
  callbacks: BoardCallbacks,
  ui: BoardUiState = DEFAULT_BOARD_UI,
): void {
  const { rows, cols } = state;
  const width = cols * CELL + PAD * 2;
  const height = rows * CELL + PAD * 2;
  const occupant = buildOccupant(state);
  const blockedSet = new Set(ui.blockedSeamIds);
  // 已压线缝以布边对登记为准（试摆转向/对调后仍能正确标出）。
  const pressedSet = new Set(buildSeamViews(state).filter((v) => v.pressed).map((v) => v.id));

  mount.innerHTML = '';
  const board = document.createElement('div');
  board.className = `board${ui.trial ? ' trial-mode' : ''}`;
  board.style.width = `${width}px`;
  board.style.height = `${height}px`;

  // 被拦阻缝连着的格位也加红框，便于师傅定位。
  const blockedCells = new Set<number>();
  for (const s of buildSeams(rows, cols)) {
    if (blockedSet.has(s.id)) {
      blockedCells.add(s.a);
      blockedCells.add(s.b);
    }
  }

  // ---- 布片单元格（编号与朝向跟随当前占据该格的布片） ----
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const pieceId = occupant[idx] ?? idx;
      const rot = state.pieceRot[pieceId] ?? 0;
      const inFrame =
        state.frame !== null &&
        r >= state.frame.r0 &&
        r <= state.frame.r1 &&
        c >= state.frame.c0 &&
        c <= state.frame.c1;
      const selected = ui.selectedPieceId === pieceId;
      const cell = document.createElement('div');
      cell.className = [
        'cell',
        inFrame ? 'in-frame' : '',
        ui.trial ? 'piece-cell' : '',
        selected ? 'selected' : '',
        blockedCells.has(idx) ? 'blocked-endpoint' : '',
      ]
        .filter(Boolean)
        .join(' ');
      cell.style.left = `${PAD + c * CELL}px`;
      cell.style.top = `${PAD + r * CELL}px`;
      cell.style.width = `${CELL}px`;
      cell.style.height = `${CELL}px`;
      cell.dataset.row = String(r);
      cell.dataset.col = String(c);
      cell.dataset.cell = String(idx);
      cell.dataset.pieceId = String(pieceId);
      if (ui.trial) cell.setAttribute('role', 'button');
      cell.setAttribute(
        'aria-label',
        `布片 ${pieceId + 1}，当前朝向顺时针 ${rot * 90} 度，原层数 ${state.baseLayers[pieceId] ?? 0}`,
      );
      cell.innerHTML = `<span class="cell-label">片 ${pieceId + 1}</span>
        <span class="orient-badge" title="布片 ${pieceId + 1} 的朝向：顺时针 ${rot * 90}°（箭头指向布片原上边）">
          <span class="orient-arrow" style="transform: rotate(${rot * 90}deg)">↑</span>
          <span class="orient-deg">${rot * 90}°</span>
        </span>
        <span class="cell-base">原 ${state.baseLayers[pieceId] ?? 0} 层</span>`;
      cell.addEventListener('click', () => {
        if (ui.trial) callbacks.onPieceTap?.(pieceId, idx);
      });
      board.appendChild(cell);
    }
  }

  // ---- 框选高亮层 ----
  if (state.frame) {
    const f = state.frame;
    const overlay = document.createElement('div');
    overlay.className = 'frame-overlay';
    overlay.style.left = `${PAD + f.c0 * CELL}px`;
    overlay.style.top = `${PAD + f.r0 * CELL}px`;
    overlay.style.width = `${(f.c1 - f.c0 + 1) * CELL}px`;
    overlay.style.height = `${(f.r1 - f.r0 + 1) * CELL}px`;
    board.appendChild(overlay);
  }

  // ---- 布角层数角标 ----
  if (result.feasible) {
    const byCell = new Map<number, CornerResult[]>();
    for (const corner of result.corners) {
      const list = byCell.get(corner.cell) ?? [];
      list.push(corner);
      byCell.set(corner.cell, list);
    }
    for (const [cellIdx, list] of byCell) {
      const r = Math.floor(cellIdx / cols);
      const c = cellIdx % cols;
      for (const corner of list) {
        const badge = document.createElement('span');
        badge.className = `corner-badge corner-${corner.corner} ${
          corner.ok ? 'ok' : 'bad'
        } ${corner.inFrame ? 'in-frame' : ''}`;
        const bx = PAD + c * CELL;
        const by = PAD + r * CELL;
        const pos: Record<number, { left: number; top: number }> = {
          0: { left: bx - 12, top: by - 12 },
          1: { left: bx + CELL - 12, top: by - 12 },
          2: { left: bx - 12, top: by + CELL - 12 },
          3: { left: bx + CELL - 12, top: by + CELL - 12 },
        };
        badge.style.left = `${pos[corner.corner].left}px`;
        badge.style.top = `${pos[corner.corner].top}px`;
        badge.textContent = String(corner.value);
        badge.title = `${corner.inFrame ? '框内' : '框外'}布角：${corner.value} 层 / 上限 ${corner.capacity}`;
        board.appendChild(badge);
      }
    }
  }

  // ---- 缝份线（SVG）与箭头 ----
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.classList.add('seam-svg');

  const defs = document.createElementNS(svgNS, 'defs');
  defs.innerHTML = `<marker id="arrow" markerWidth="8" markerHeight="8" refX="6" refY="3"
      orient="auto" markerUnits="strokeWidth">
      <path d="M0,0 L6,3 L0,6 Z" fill="currentColor"></path>
    </marker>`;
  svg.appendChild(defs);

  const seamList = buildSeams(state.rows, state.cols);
  const dirById = new Map<number, 'a' | 'b'>();
  if (result.feasible) {
    for (const s of result.seams) dirById.set(s.id, s.dir);
  }

  for (const seam of seamList) {
    const geo = seamGeometry(seam.id, rows, cols);
    const x = PAD + geo.col * CELL;
    const y = PAD + geo.row * CELL;
    const x1 = geo.horizontal ? x : x;
    const y1 = geo.horizontal ? y : y;
    const x2 = geo.horizontal ? x + CELL : x;
    const y2 = geo.horizontal ? y : y + CELL;
    const fixed = pressedSet.has(seam.id);
    const blocked = blockedSet.has(seam.id);

    const line = document.createElementNS(svgNS, 'line');
    line.setAttribute('x1', String(x1));
    line.setAttribute('y1', String(y1));
    line.setAttribute('x2', String(x2));
    line.setAttribute('y2', String(y2));
    line.classList.add('seam-line');
    if (fixed) line.classList.add('fixed');
    if (blocked) line.classList.add('blocked');
    svg.appendChild(line);

    // 熨向箭头：缝份倒向哪片，箭头就指向那片一侧
    const dir = dirById.get(seam.id);
    if (dir) {
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const offset = CELL * 0.22;
      let ax = cx;
      let ay = cy;
      if (geo.horizontal) {
        const towardsA = dir === 'a'; // a 在上
        ay = cy + (towardsA ? -offset : offset);
      } else {
        const towardsA = dir === 'a'; // a 在左
        ax = cx + (towardsA ? -offset : offset);
      }
      const arrow = document.createElementNS(svgNS, 'line');
      arrow.setAttribute('x1', String(cx));
      arrow.setAttribute('y1', String(cy));
      arrow.setAttribute('x2', String(ax));
      arrow.setAttribute('y2', String(ay));
      arrow.classList.add('seam-arrow');
      arrow.setAttribute('marker-end', 'url(#arrow)');
      svg.appendChild(arrow);
    }

    // 拦阻标记：红底“拦”字徽标，压在缝中点
    if (blocked) {
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const mark = document.createElementNS(svgNS, 'g');
      mark.classList.add('block-mark');
      const circle = document.createElementNS(svgNS, 'circle');
      circle.setAttribute('cx', String(cx));
      circle.setAttribute('cy', String(cy));
      circle.setAttribute('r', '11');
      circle.classList.add('block-mark-circle');
      const text = document.createElementNS(svgNS, 'text');
      text.setAttribute('x', String(cx));
      text.setAttribute('y', String(cy + 0.5));
      text.classList.add('block-mark-text');
      text.textContent = '拦';
      mark.appendChild(circle);
      mark.appendChild(text);
      svg.appendChild(mark);
    }

    // 点击热区
    const hit = document.createElementNS(svgNS, 'line');
    hit.setAttribute('x1', String(x1));
    hit.setAttribute('y1', String(y1));
    hit.setAttribute('x2', String(x2));
    hit.setAttribute('y2', String(y2));
    hit.classList.add('seam-hit');
    hit.setAttribute('data-seam-id', String(seam.id));
    hit.addEventListener('click', () => callbacks.onSeamClick(seam.id));
    svg.appendChild(hit);
  }
  board.appendChild(svg);

  // ---- 拖动框选 ----
  let dragStart: { r: number; c: number } | null = null;

  board.addEventListener('pointerdown', (e) => {
    const target = e.target as HTMLElement;
    if (target.closest('.seam-hit')) return; // 缝份点击优先
    const cellEl = target.closest('.cell') as HTMLElement | null;
    if (!cellEl) return;
    dragStart = {
      r: Number(cellEl.dataset.row),
      c: Number(cellEl.dataset.col),
    };
    board.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  });

  board.addEventListener('pointermove', (e) => {
    if (!dragStart) return;
    const el = document.elementFromPoint?.(e.clientX, e.clientY) as HTMLElement | null;
    const cellEl = el?.closest('.cell') as HTMLElement | null;
    if (!cellEl) return;
    const r = Number(cellEl.dataset.row);
    const c = Number(cellEl.dataset.col);
    const r0 = Math.min(dragStart.r, r);
    const r1 = Math.max(dragStart.r, r);
    const c0 = Math.min(dragStart.c, c);
    const c1 = Math.max(dragStart.c, c);
    if (
      !state.frame ||
      state.frame.r0 !== r0 ||
      state.frame.r1 !== r1 ||
      state.frame.c0 !== c0 ||
      state.frame.c1 !== c1
    ) {
      callbacks.onFrameDrag(r0, c0, r1, c1);
    }
  });

  board.addEventListener('pointerup', () => {
    dragStart = null;
  });

  mount.appendChild(board);
}
