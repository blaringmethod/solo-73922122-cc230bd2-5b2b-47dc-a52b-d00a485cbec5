import './style.css';
import { solve, type SolverResult } from './solver';
import {
  MAX_DIM,
  MIN_DIM,
  DEFAULT_LIMIT,
  createInitialState,
  resizeState,
  toSolverInput,
  buildSeamViews,
  buildOccupant,
  normalizeInt,
  type AppState,
  type SeamView,
} from './model';
import {
  attemptSwap,
  attemptRotate,
  registerSeamAllowance,
  registerSeamFixed,
  formatBlockMessage,
} from './trial';
import { renderBoard, type BoardUiState } from './board';

const root = document.querySelector<HTMLDivElement>('#app')!;

root.innerHTML = `
  <header class="page-header">
    <h1>厚料压脚换用试算</h1>
    <p class="subtitle">在拼布图上框选一块矩形区域，计算只放宽框内布角时所需的最小层数上限，并给出一份全图缝份熨向。框外仍按普通压脚上限执行。新增<b>试摆</b>：锁定行列后可对调两片布或把单片顺时针转 90°，层数按相接的布边记忆。</p>
  </header>

  <section class="toolbar" aria-label="全局参数">
    <label>行数
      <input id="rows-input" type="number" min="${MIN_DIM}" max="${MAX_DIM}" />
    </label>
    <label>列数
      <input id="cols-input" type="number" min="${MIN_DIM}" max="${MAX_DIM}" />
    </label>
    <label>普通压脚层数上限
      <input id="limit-input" type="number" min="0" />
    </label>
    <button id="clear-frame-btn" type="button">清除框选</button>
    <button id="reset-btn" type="button" class="ghost">全部重置</button>
  </section>

  <main class="layout">
    <section class="board-card">
      <div class="board-hint">
        按住布片拖动可框选矩形（再拖一次即重选）；点击缝份线可在右侧登记压线朝向与层数。
        角标为该布角最终层数，<b>绿</b>＝达标，<b>红</b>＝超上限。
        开启<b>试摆</b>后行列锁定：点选一片布，再点另一片即对调；选中后可把该片顺时针转 90°。
        图上标出布片编号与朝向，原层数随布片走；缝份层数记在相接的两条布边上。
      </div>
      <div class="trial-bar" id="trial-bar">
        <button id="trial-toggle-btn" type="button">进入试摆（对调 / 转向）</button>
        <button id="trial-rotate-btn" type="button" class="ghost" disabled>顺时针转 90°</button>
        <span id="trial-status" class="trial-status"></span>
      </div>
      <div id="trial-notice" class="trial-notice" role="status" hidden></div>
      <div id="board-wrap" class="board-wrap"></div>
      <div id="seam-panel" class="seam-panel" hidden>
        <div class="seam-panel-head">
          <span id="seam-panel-title"></span>
          <button id="seam-panel-close" type="button" class="ghost small">关闭</button>
        </div>
        <label>缝份层数（记在当前相接的两条布边上）
          <input id="seam-allowance" type="number" min="0" />
        </label>
        <fieldset class="dir-group">
          <legend>压线登记（登记后不能翻熨；连着压线缝的布片不能试摆）</legend>
          <label><input type="radio" name="seam-fixed" value="a" /> <span id="seam-dir-a"></span></label>
          <label><input type="radio" name="seam-fixed" value="b" /> <span id="seam-dir-b"></span></label>
          <label><input type="radio" name="seam-fixed" value="" /> 未登记（可翻熨 / 可试摆）</label>
        </fieldset>
      </div>
    </section>

    <aside class="side-card">
      <h2>试算结果</h2>
      <div id="result-panel"></div>
      <h2>布片原层数（随布片走）</h2>
      <div id="base-panel" class="base-panel"></div>
    </aside>
  </main>

  <footer class="page-footer">
    规则：缝份倒向哪片，就在接缝两端给那片的两个布角各加该缝份的层数；已压线缝份朝向锁定。
    试摆中两条布边第一次相接用默认层数（即使仍是原来的两片）；原来量过的两条边重新相接时，取回最后一次登记的层数。
    要换位/转向的布片只要连着已压线的缝，操作即被拦住并点名那条缝，棋盘与登记原样保留。
  </footer>
`;

let state: AppState = createInitialState(2, 2);
let result: SolverResult = solve(toSolverInput(state));
let selectedSeamId: number | null = null;
let selectedPieceId: number | null = null;
let blockedSeamIds: number[] = [];
let notice: { kind: 'block' | 'ok'; text: string } | null = null;

const rowsInput = document.querySelector<HTMLInputElement>('#rows-input')!;
const colsInput = document.querySelector<HTMLInputElement>('#cols-input')!;
const limitInput = document.querySelector<HTMLInputElement>('#limit-input')!;
const boardWrap = document.querySelector<HTMLDivElement>('#board-wrap')!;
const resultPanel = document.querySelector<HTMLDivElement>('#result-panel')!;
const basePanel = document.querySelector<HTMLDivElement>('#base-panel')!;
const seamPanel = document.querySelector<HTMLDivElement>('#seam-panel')!;
const trialToggleBtn = document.querySelector<HTMLButtonElement>('#trial-toggle-btn')!;
const trialRotateBtn = document.querySelector<HTMLButtonElement>('#trial-rotate-btn')!;
const trialStatus = document.querySelector<HTMLSpanElement>('#trial-status')!;
const trialNotice = document.querySelector<HTMLDivElement>('#trial-notice')!;

function recompute(): void {
  result = solve(toSolverInput(state));
}

function boardUi(): BoardUiState {
  return {
    trial: state.trial,
    selectedPieceId,
    blockedSeamIds,
  };
}

function paintBoard(): void {
  renderBoard(boardWrap, state, result, boardCallbacks, boardUi());
}

function renderNotice(): void {
  if (!notice) {
    trialNotice.hidden = true;
    trialNotice.textContent = '';
    trialNotice.className = 'trial-notice';
    return;
  }
  trialNotice.hidden = false;
  trialNotice.className = `trial-notice ${notice.kind}`;
  trialNotice.textContent = notice.text;
}

function renderTrialBar(): void {
  trialToggleBtn.textContent = state.trial ? '退出试摆（保留当前摆位）' : '进入试摆（对调 / 转向）';
  trialRotateBtn.disabled = !state.trial || selectedPieceId === null;
  rowsInput.disabled = state.trial;
  colsInput.disabled = state.trial;
  if (!state.trial) {
    trialStatus.textContent = '试摆未开启：开启后行列锁定，可点选布片对调，或把选中的单片顺时针转 90°。';
  } else if (selectedPieceId === null) {
    trialStatus.textContent = '试摆中：点棋盘上的一片布选中；再点另一片即对调，或选中后点“顺时针转 90°”。';
  } else {
    trialStatus.textContent = `已选 片 ${selectedPieceId + 1}（朝向 ${
      state.pieceRot[selectedPieceId] * 90
    }°）：再点另一片对调，或点“顺时针转 90°”继续转向。`;
  }
}

const boardCallbacks = {
  onFrameDrag: (r0: number, c0: number, r1: number, c1: number) => {
    state.frame = { r0, c0, r1, c1 };
    recompute();
    paintBoard();
    renderResult();
  },
  onSeamClick: (id: number) => {
    selectedSeamId = id;
    renderSeamPanel();
  },
  onPieceTap: (pieceId: number) => {
    if (!state.trial) return;
    if (selectedPieceId === null) {
      selectedPieceId = pieceId;
      blockedSeamIds = [];
      notice = null;
    } else if (selectedPieceId === pieceId) {
      // 再点同一片：取消选择
      selectedPieceId = null;
      blockedSeamIds = [];
      notice = null;
    } else {
      const pieceA = selectedPieceId;
      const pieceB = pieceId;
      const move = attemptSwap(state, pieceA, pieceB);
      if (!move.ok) {
        blockedSeamIds = move.blockers.map((v) => v.id);
        notice = {
          kind: 'block',
          text: formatBlockMessage(move.blockers, `对调 片 ${pieceA + 1} 与 片 ${pieceB + 1}`),
        };
        // 选中保持在第一片，方便师傅改选或解除压线；状态本身未改动。
      } else {
        selectedPieceId = null;
        blockedSeamIds = [];
        notice = {
          kind: 'ok',
          text: `已对调 片 ${pieceA + 1} 与 片 ${pieceB + 1}：框选与压脚上限保留，已按眼下相接的布边重算。`,
        };
        recompute();
      }
    }
    paintBoard();
    renderResult();
    renderTrialBar();
    renderNotice();
  },
};

function rotateSelectedPiece(): void {
  const pieceId = selectedPieceId;
  if (!state.trial || pieceId === null) return;
  const move = attemptRotate(state, pieceId);
  if (!move.ok) {
    blockedSeamIds = move.blockers.map((v) => v.id);
    notice = {
      kind: 'block',
      text: formatBlockMessage(move.blockers, `把 片 ${pieceId + 1} 顺时针转 90°`),
    };
  } else {
    blockedSeamIds = [];
    notice = {
      kind: 'ok',
      text: `片 ${pieceId + 1} 已顺时针转 90°（当前朝向 ${state.pieceRot[pieceId] * 90}°）：框选与压脚上限保留，已按眼下相接的布边重算。`,
    };
    recompute();
  }
  paintBoard();
  renderResult();
  renderTrialBar();
  renderNotice();
}

function fullRender(): void {
  rowsInput.value = String(state.rows);
  colsInput.value = String(state.cols);
  limitInput.value = String(state.normalLimit);
  paintBoard();
  renderBasePanel();
  renderResult();
  renderSeamPanel();
  renderTrialBar();
  renderNotice();
}

function currentSeamView(): SeamView | null {
  if (selectedSeamId === null) return null;
  return buildSeamViews(state).find((v) => v.id === selectedSeamId) ?? null;
}

function renderResult(): void {
  const occupant = buildOccupant(state);
  if (!result.feasible) {
    resultPanel.innerHTML = `
      <div class="result-bad">
        <b>无解</b>
        <p>${result.reason ?? '当前参数下不存在可行熨向。'}</p>
        <p class="muted">旧排法已撤下；布片数据、压线登记、试摆摆位与框选均保留，调整后自动重算。</p>
      </div>`;
    return;
  }

  const frameBlock =
    result.minInnerLimit === null
      ? `<div class="kv"><span>放宽框</span><b>未选择</b></div>
         <div class="kv"><span>全图最大布角层数</span><b>${result.maxOutsideCorner ?? 0}</b> ≤ 普通上限 ${result.normalLimit}</div>`
      : `<div class="kv"><span>框内最小层数上限</span><b class="big">${result.minInnerLimit}</b></div>
         <div class="kv"><span>框内实际最大布角</span><b>${result.maxFrameCorner ?? 0}</b></div>
         <div class="kv"><span>框外最大布角 / 普通上限</span><b>${result.maxOutsideCorner ?? 0}</b> / ${result.normalLimit}</div>`;

  const seamRows = result.seams
    .map((s) => {
      const aPiece = occupant[s.a] ?? s.a;
      const bPiece = occupant[s.b] ?? s.b;
      const dirPiece = occupant[s.dir === 'a' ? s.a : s.b] ?? (s.dir === 'a' ? s.a : s.b);
      const dirText = `片 ${dirPiece + 1}`;
      return `<tr class="${s.fixed ? 'fixed-row' : ''}">
        <td>缝 ${s.id + 1}</td>
        <td>片 ${aPiece + 1} ↔ 片 ${bPiece + 1}</td>
        <td>倒向 ${dirText}</td>
        <td>${s.fixed ? '🔒 已压线' : '可翻熨'}</td>
      </tr>`;
    })
    .join('');

  resultPanel.innerHTML = `
    <div class="result-ok">
      <b>可行</b>
      ${frameBlock}
    </div>
    <div class="table-scroll">
      <table class="seam-table">
        <thead><tr><th>缝份</th><th>相邻布片（当前摆位）</th><th>熨向</th><th>状态</th></tr></thead>
        <tbody>${seamRows}</tbody>
      </table>
    </div>`;
}

function renderBasePanel(): void {
  basePanel.innerHTML = '';
  // 布片编号固定为 pieceId 0..N-1；原层数是布片属性，试摆中不随格位改变顺序。
  for (let piece = 0; piece < state.baseLayers.length; piece++) {
    const wrap = document.createElement('label');
    wrap.className = 'base-input';
    wrap.innerHTML = `<span>片 ${piece + 1} 原层</span>`;
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.value = String(state.baseLayers[piece]);
    input.addEventListener('change', () => {
      state.baseLayers[piece] = normalizeInt(input.value, state.baseLayers[piece]);
      input.value = String(state.baseLayers[piece]);
      recompute();
      paintBoard();
      renderResult();
    });
    wrap.appendChild(input);
    basePanel.appendChild(wrap);
  }
}

function renderSeamPanel(): void {
  const view = currentSeamView();
  if (!view) {
    seamPanel.hidden = true;
    return;
  }
  seamPanel.hidden = false;
  document.querySelector<HTMLSpanElement>('#seam-panel-title')!.textContent =
    `缝 ${view.id + 1}：片 ${view.aPiece + 1} ↔ 片 ${view.bPiece + 1}（当前相接布边）`;
  document.querySelector<HTMLSpanElement>('#seam-dir-a')!.textContent =
    `倒向片 ${view.aPiece + 1}`;
  document.querySelector<HTMLSpanElement>('#seam-dir-b')!.textContent =
    `倒向片 ${view.bPiece + 1}`;

  const allowanceInput = document.querySelector<HTMLInputElement>('#seam-allowance')!;
  allowanceInput.value = String(view.allowance);

  const radios = document.querySelectorAll<HTMLInputElement>('input[name="seam-fixed"]');
  radios.forEach((radio) => {
    radio.checked = radio.value === (view.fixedDir ?? '');
  });
}

// ---- 试摆工具栏事件 ----

trialToggleBtn.addEventListener('click', () => {
  state.trial = !state.trial;
  selectedPieceId = null;
  blockedSeamIds = [];
  notice = null;
  paintBoard();
  renderResult();
  renderTrialBar();
  renderNotice();
});

trialRotateBtn.addEventListener('click', rotateSelectedPiece);

// ---- 全局参数事件 ----

rowsInput.addEventListener('change', () => {
  if (state.trial) return; // 试摆锁定行列（输入框已禁用，双保险）
  const n = Math.max(MIN_DIM, Math.min(MAX_DIM, normalizeInt(rowsInput.value, state.rows)));
  state = resizeState(state, n, state.cols);
  selectedSeamId = null;
  selectedPieceId = null;
  blockedSeamIds = [];
  notice = null;
  recompute();
  fullRender();
});

colsInput.addEventListener('change', () => {
  if (state.trial) return;
  const n = Math.max(MIN_DIM, Math.min(MAX_DIM, normalizeInt(colsInput.value, state.cols)));
  state = resizeState(state, state.rows, n);
  selectedSeamId = null;
  selectedPieceId = null;
  blockedSeamIds = [];
  notice = null;
  recompute();
  fullRender();
});

limitInput.addEventListener('change', () => {
  state.normalLimit = Math.max(0, normalizeInt(limitInput.value, DEFAULT_LIMIT));
  limitInput.value = String(state.normalLimit);
  recompute();
  paintBoard();
  renderResult();
});

document.querySelector<HTMLButtonElement>('#clear-frame-btn')!.addEventListener('click', () => {
  state.frame = null;
  recompute();
  paintBoard();
  renderResult();
});

document.querySelector<HTMLButtonElement>('#reset-btn')!.addEventListener('click', () => {
  state = createInitialState(state.rows, state.cols);
  selectedSeamId = null;
  selectedPieceId = null;
  blockedSeamIds = [];
  notice = null;
  recompute();
  fullRender();
});

document.querySelector<HTMLButtonElement>('#seam-panel-close')!.addEventListener('click', () => {
  selectedSeamId = null;
  renderSeamPanel();
});

document.querySelector<HTMLInputElement>('#seam-allowance')!.addEventListener('change', (e) => {
  if (selectedSeamId === null) return;
  const input = e.target as HTMLInputElement;
  const fallback = currentSeamView()?.allowance ?? 1;
  const v = Math.max(0, normalizeInt(input.value, fallback));
  registerSeamAllowance(state, selectedSeamId, v);
  input.value = String(v);
  recompute();
  paintBoard();
  renderResult();
});

document.querySelectorAll<HTMLInputElement>('input[name="seam-fixed"]').forEach((radio) => {
  radio.addEventListener('change', () => {
    if (selectedSeamId === null) return;
    const value = radio.value;
    const dir = value === 'a' || value === 'b' ? value : null;
    registerSeamFixed(state, selectedSeamId, dir);
    recompute();
    paintBoard();
    renderResult();
  });
});

fullRender();
