// @vitest-environment jsdom
import { describe, it, expect, beforeAll } from 'vitest';

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  await import('./main');
});

function fireChange(el: HTMLInputElement): void {
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

/** jsdom 的 SVG 元素没有 HTMLElement.click()，统一派发冒泡 click。 */
function clickEl(el: Element): void {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

function cellByPiece(piece: number): HTMLElement {
  const el = document.querySelector<HTMLElement>(`.cell[data-piece-id="${piece}"]`);
  if (!el) throw new Error(`未找到布片 ${piece + 1} 的单元格`);
  return el;
}

function seamHit(id: number): SVGLineElement {
  const el = document.querySelector<SVGLineElement>(`.seam-hit[data-seam-id="${id}"]`);
  if (!el) throw new Error(`未找到缝 ${id + 1} 的点击热区`);
  return el;
}

function orientDeg(piece: number): string {
  return cellByPiece(piece).querySelector<HTMLElement>('.orient-deg')?.textContent ?? '';
}

function setAllowance(value: string): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>('#seam-allowance')!;
  input.value = value;
  fireChange(input);
  return input;
}

describe('试摆页面交互（jsdom 冒烟 + 规定自测路径）', () => {
  it('转回原边恢复层数：新边对默认层数、原边对取回末次登记', () => {
    document.querySelector<HTMLButtonElement>('#reset-btn')!.click();

    const rowsInput = document.querySelector<HTMLInputElement>('#rows-input')!;
    const colsInput = document.querySelector<HTMLInputElement>('#cols-input')!;
    const toggleBtn = document.querySelector<HTMLButtonElement>('#trial-toggle-btn')!;
    const rotateBtn = document.querySelector<HTMLButtonElement>('#trial-rotate-btn')!;
    const panelTitle = document.querySelector<HTMLSpanElement>('#seam-panel-title')!;
    const allowance = document.querySelector<HTMLInputElement>('#seam-allowance')!;

    // 初始不在试摆：行列可编辑，朝向标 0°
    expect(rowsInput.disabled).toBe(false);
    expect(colsInput.disabled).toBe(false);
    expect(orientDeg(0)).toBe('0°');

    // 进入试摆：行列锁定，单元格进入可点选样式
    toggleBtn.click();
    expect(rowsInput.disabled).toBe(true);
    expect(colsInput.disabled).toBe(true);
    expect(toggleBtn.textContent).toContain('退出试摆');
    expect(cellByPiece(0).classList.contains('piece-cell')).toBe(true);
    expect(rotateBtn.disabled).toBe(true); // 尚未选中布片

    // 缝 3（id2）：顶行竖直缝，片1 ↔ 片2；原边对第一次打开是默认 1 层
    clickEl(seamHit(2));
    expect(document.querySelector<HTMLDivElement>('#seam-panel')!.hidden).toBe(false);
    expect(panelTitle.textContent).toContain('缝 3');
    expect(panelTitle.textContent).toContain('片 1');
    expect(panelTitle.textContent).toContain('片 2');
    expect(allowance.value).toBe('1');
    setAllowance('4'); // 原边对登记 4 层

    // 选中片1，顺时针转 90°：编号仍在格 0，朝向标 90°
    cellByPiece(0).click();
    expect(rotateBtn.disabled).toBe(false);
    rotateBtn.click();
    expect(orientDeg(0)).toBe('90°');
    expect(
      document.querySelector('.cell[data-cell="0"]')!.getAttribute('data-piece-id'),
    ).toBe('0');

    // 同一网格缝 3 现在相接的是新布边对（仍是片1、片2 两片）-> 默认层数
    clickEl(seamHit(2));
    expect(allowance.value).toBe('1');
    setAllowance('5'); // 新边对登记 5 层

    // 再转三次回到原朝向（共四次）
    for (let i = 0; i < 3; i++) rotateBtn.click();
    expect(orientDeg(0)).toBe('0°');

    // 重开缝 3：原来量过的边重新相接，取回最后登记的 4
    clickEl(seamHit(2));
    expect(allowance.value).toBe('4');

    // 再转一次回到登记过 5 的那条边，取回 5
    rotateBtn.click();
    expect(orientDeg(0)).toBe('90°');
    clickEl(seamHit(2));
    expect(allowance.value).toBe('5');

    // 转回原边对，为压线拦截场景复位朝向
    for (let i = 0; i < 3; i++) rotateBtn.click();
    expect(orientDeg(0)).toBe('0°');
  });

  it('压线拦截：点名拦阻缝、高亮、摆位与登记原样；解除后可转', () => {
    document.querySelector<HTMLButtonElement>('#reset-btn')!.click();
    document.querySelector<HTMLButtonElement>('#trial-toggle-btn')!.click();
    const rotateBtn = document.querySelector<HTMLButtonElement>('#trial-rotate-btn')!;
    const notice = document.querySelector<HTMLDivElement>('#trial-notice')!;
    const resultPanel = document.querySelector<HTMLDivElement>('#result-panel')!;

    // 在缝 1（id0：片1 ↔ 片3）登记压线倒向 a（上侧片1）
    clickEl(seamHit(0));
    const radioA = document.querySelector<HTMLInputElement>(
      'input[name="seam-fixed"][value="a"]',
    )!;
    radioA.checked = true;
    fireChange(radioA);
    expect(resultPanel.textContent).toContain('可行');
    expect(resultPanel.textContent).toContain('已压线');
    expect(document.querySelectorAll('.seam-line.fixed').length).toBe(1);

    // 选中片1 并尝试转向 -> 被缝 1 拦住
    cellByPiece(0).click();
    rotateBtn.click();
    expect(notice.hidden).toBe(false);
    expect(notice.classList.contains('block')).toBe(true);
    expect(notice.textContent).toContain('缝 1');
    expect(notice.textContent).toContain('片 1');
    expect(document.querySelectorAll('.seam-line.blocked').length).toBe(1);
    expect(document.querySelector('.block-mark')).not.toBeNull();
    expect(orientDeg(0)).toBe('0°'); // 转向未生效

    // 再点片2 尝试对调 -> 同样被缝 1 拦住；棋盘摆位原样
    cellByPiece(1).click();
    expect(notice.textContent).toContain('缝 1');
    expect(document.querySelector('.cell[data-cell="0"]')!.getAttribute('data-piece-id')).toBe('0');
    expect(document.querySelector('.cell[data-cell="1"]')!.getAttribute('data-piece-id')).toBe('1');
    expect(document.querySelector('.cell[data-cell="2"]')!.getAttribute('data-piece-id')).toBe('2');
    expect(document.querySelector('.cell[data-cell="3"]')!.getAttribute('data-piece-id')).toBe('3');
    // 压线登记原样保留
    expect(radioA.checked).toBe(true);
    expect(document.querySelectorAll('.seam-line.fixed').length).toBe(1);

    // 解除压线登记后，转向成功，拦阻高亮清除
    const radioNone = document.querySelector<HTMLInputElement>(
      'input[name="seam-fixed"][value=""]',
    )!;
    radioNone.checked = true;
    fireChange(radioNone);
    rotateBtn.click();
    expect(orientDeg(0)).toBe('90°');
    expect(document.querySelectorAll('.seam-line.blocked').length).toBe(0);
    expect(notice.classList.contains('ok')).toBe(true);
    expect(notice.textContent).toContain('顺时针转 90°');
  });

  it('对调成功后保留框选与压脚上限，并按当前布边重算', () => {
    document.querySelector<HTMLButtonElement>('#reset-btn')!.click();
    const limitInput = document.querySelector<HTMLInputElement>('#limit-input')!;
    limitInput.value = '4';
    fireChange(limitInput);

    // jsdom 未实现 elementFromPoint / setPointerCapture，打桩后用指针拖出 2×2 整框
    const proto = Element.prototype as unknown as {
      setPointerCapture?: (id: number) => void;
    };
    const origCapture = proto.setPointerCapture;
    proto.setPointerCapture = () => {};
    const doc = document as Document & {
      elementFromPoint?: (x: number, y: number) => Element | null;
    };
    const origElementFromPoint = doc.elementFromPoint;
    try {
      const c00 = document.querySelector<HTMLElement>('.cell[data-cell="0"]')!;
      const c11 = document.querySelector<HTMLElement>('.cell[data-cell="3"]')!;
      c00.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 }));
      doc.elementFromPoint = () => c11;
      document
        .querySelector('.board')!
        .dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1 }));
    } finally {
      proto.setPointerCapture = origCapture;
      doc.elementFromPoint = origElementFromPoint;
    }
    expect(document.querySelector('.frame-overlay')).not.toBeNull();
    expect(document.querySelector<HTMLDivElement>('#result-panel')!.textContent).toContain(
      '框内最小层数上限',
    );

    // 进入试摆，点片1 再点片2 对调
    document.querySelector<HTMLButtonElement>('#trial-toggle-btn')!.click();
    cellByPiece(0).click();
    cellByPiece(1).click();

    // 两片布交换格位（编号跟随布片）
    expect(document.querySelector('.cell[data-cell="0"]')!.getAttribute('data-piece-id')).toBe('1');
    expect(document.querySelector('.cell[data-cell="1"]')!.getAttribute('data-piece-id')).toBe('0');
    // 框选与压脚上限保留，结果仍按眼下布边重算
    expect(document.querySelector('.frame-overlay')).not.toBeNull();
    expect(limitInput.value).toBe('4');
    const panel = document.querySelector<HTMLDivElement>('#result-panel')!;
    expect(panel.textContent).toContain('可行');
    expect(panel.textContent).toContain('框内最小层数上限');
    const notice = document.querySelector<HTMLDivElement>('#trial-notice')!;
    expect(notice.classList.contains('ok')).toBe(true);
    expect(notice.textContent).toContain('已对调');
    // 结果表中相邻布片编号按当前摆位显示：缝3（id2）现在是 片2(格0) ↔ 片1(格1)
    const rows = Array.from(panel.querySelectorAll('tbody tr'));
    const seam3Row = rows[2]; // id2 -> 表中第三行
    expect(seam3Row.textContent).toContain('片 2');
    expect(seam3Row.textContent).toContain('片 1');
  });

  it('退出试摆恢复行列编辑且摆位保留；重置回到初始', () => {
    document.querySelector<HTMLButtonElement>('#reset-btn')!.click();
    const rowsInput = document.querySelector<HTMLInputElement>('#rows-input')!;
    const toggleBtn = document.querySelector<HTMLButtonElement>('#trial-toggle-btn')!;
    const rotateBtn = document.querySelector<HTMLButtonElement>('#trial-rotate-btn')!;

    expect(rowsInput.disabled).toBe(false);
    toggleBtn.click();
    expect(rowsInput.disabled).toBe(true);
    cellByPiece(0).click();
    rotateBtn.click();
    expect(orientDeg(0)).toBe('90°');

    // 退出试摆：行列输入恢复，转向摆位保留
    toggleBtn.click();
    expect(rowsInput.disabled).toBe(false);
    expect(toggleBtn.textContent).toContain('进入试摆');
    expect(orientDeg(0)).toBe('90°');

    // 退出后可改行列：改成 1 行 2 列
    rowsInput.value = '1';
    fireChange(rowsInput);
    expect(document.querySelectorAll('.cell').length).toBe(2);
    expect(rowsInput.value).toBe('1');

    // 改回 2 行 2 列（重置按钮会保留当前行列，故先恢复维度）
    rowsInput.value = '2';
    fireChange(rowsInput);
    expect(document.querySelectorAll('.cell').length).toBe(4);

    // 全部重置回到 2×2 初始朝向
    document.querySelector<HTMLButtonElement>('#reset-btn')!.click();
    expect(rowsInput.value).toBe('2');
    expect(document.querySelectorAll('.cell').length).toBe(4);
    expect(orientDeg(0)).toBe('0°');
  });
});
