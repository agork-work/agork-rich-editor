import { blockText, normalizeRuns, type Run, type TextBlock } from "./model";

// Tabelas no modelo: cada célula de origem é um bloco de texto com `table: {row, col, rowspan?, colspan?}`.
// Uma célula mesclada ocupa várias posições da grade; as posições que ela cobre não têm bloco próprio.
// Os blocos de uma tabela são consecutivos e ordenados por linha e coluna. As operações montam a grade
// como uma lista de células de origem, mudam a lista e gravam de volta; quem chama decide o cursor.

export type Bounds = { start: number; end: number };

// Célula de origem com seu retângulo na grade.
type Anchor = { block: TextBlock; row: number; col: number; rowSpan: number; colSpan: number };

// Faixa [start, end) dos blocos da tabela que contém o bloco `index`, ou null se não for célula.
export function tableBounds(blocks: TextBlock[], index: number): Bounds | null {
  if (!blocks[index]?.table) return null;
  let start = index;
  let end = index + 1;
  while (start > 0 && blocks[start - 1].table) start -= 1;
  while (end < blocks.length && blocks[end].table) end += 1;
  return { start, end };
}

// Células da tabela com a posição delas na grade: índice do bloco (igual ao data-block) e retângulo.
export function cellGeometry(blocks: TextBlock[], bounds: Bounds): Array<{ index: number; row: number; col: number; rowSpan: number; colSpan: number }> {
  const out: Array<{ index: number; row: number; col: number; rowSpan: number; colSpan: number }> = [];
  for (let index = bounds.start; index < bounds.end; index += 1) {
    const { rowSpan, colSpan } = cellSpan(blocks[index]);
    out.push({ index, row: blocks[index].table!.row, col: blocks[index].table!.col, rowSpan, colSpan });
  }
  return out;
}

// Quantas linhas e colunas a grade ocupa (contando as mescladas).
export function tableSize(blocks: TextBlock[], bounds: Bounds): { rows: number; cols: number } {
  return dims(anchors(blocks, bounds));
}

// Linhas e colunas ocupadas por uma célula (1 e 1 se não estiver mesclada).
export function cellSpan(block: TextBlock): { rowSpan: number; colSpan: number } {
  return { rowSpan: block.table?.rowspan ?? 1, colSpan: block.table?.colspan ?? 1 };
}

// Índice do bloco da célula de origem (row, col) dentro de uma lista de blocos.
export function cellIndex(blocks: TextBlock[], row: number, col: number): number {
  return blocks.findIndex((block) => block.table?.row === row && block.table?.col === col);
}

// Célula de origem que cobre a posição (row, col), com seu retângulo; null se a posição está fora da tabela.
export function spanAt(blocks: TextBlock[], bounds: Bounds, row: number, col: number): { row: number; col: number; rowSpan: number; colSpan: number } | null {
  const found = anchors(blocks, bounds).find((a) => row >= a.row && row < a.row + a.rowSpan && col >= a.col && col < a.col + a.colSpan);
  return found ? { row: found.row, col: found.col, rowSpan: found.rowSpan, colSpan: found.colSpan } : null;
}

export function emptyCell(row: number, col: number): TextBlock {
  return { kind: "paragraph", runs: [], table: { row, col } };
}

export function createTable(rows: number, cols: number): TextBlock[] {
  const out: TextBlock[] = [];
  for (let row = 0; row < rows; row += 1) for (let col = 0; col < cols; col += 1) out.push(emptyCell(row, col));
  return out;
}

export function cellText(block: TextBlock): string {
  return blockText(block);
}

// Insere uma linha vazia depois da linha `row`.
export function insertRowAfter(blocks: TextBlock[], bounds: Bounds, row: number): TextBlock[] {
  return insertLine(blocks, bounds, "row", row + 1);
}

// Insere uma linha vazia antes da linha `row` (as linhas a partir dela descem).
export function insertRowBefore(blocks: TextBlock[], bounds: Bounds, row: number): TextBlock[] {
  return insertLine(blocks, bounds, "row", row);
}

// Insere uma coluna vazia depois da coluna `col`.
export function insertColumnAfter(blocks: TextBlock[], bounds: Bounds, col: number): TextBlock[] {
  return insertLine(blocks, bounds, "col", col + 1);
}

// Insere uma coluna vazia antes da coluna `col` (as colunas a partir dela avançam).
export function insertColumnBefore(blocks: TextBlock[], bounds: Bounds, col: number): TextBlock[] {
  return insertLine(blocks, bounds, "col", col);
}

// Remove a linha inteira `row`. Células mescladas que a atravessam encolhem.
export function deleteRow(blocks: TextBlock[], bounds: Bounds, row: number): TextBlock[] {
  return deleteLine(blocks, bounds, "row", row);
}

// Remove a coluna inteira `col`. Células mescladas que a atravessam encolhem.
export function deleteColumn(blocks: TextBlock[], bounds: Bounds, col: number): TextBlock[] {
  return deleteLine(blocks, bounds, "col", col);
}

// Mescla o retângulo (e tudo o que ele tocar, até ficar fechado) numa só célula, no canto superior esquerdo.
// O texto das células mescladas segue junto, separado por espaço. Devolve null se não há o que mesclar.
export type GridRect = { r0: number; c0: number; r1: number; c1: number };

// Expande o retângulo até que nenhuma célula atravesse a borda dele (o fechamento de uma seleção).
export function closedRect(blocks: TextBlock[], bounds: Bounds, rect: GridRect): GridRect {
  const list = anchors(blocks, bounds);
  let { r0, c0, r1, c1 } = rect;
  let grew = true;
  while (grew) {
    grew = false;
    for (const a of list) {
      const touches = a.row <= r1 && a.row + a.rowSpan - 1 >= r0 && a.col <= c1 && a.col + a.colSpan - 1 >= c0;
      if (!touches) continue;
      const nr0 = Math.min(r0, a.row);
      const nc0 = Math.min(c0, a.col);
      const nr1 = Math.max(r1, a.row + a.rowSpan - 1);
      const nc1 = Math.max(c1, a.col + a.colSpan - 1);
      if (nr0 !== r0 || nc0 !== c0 || nr1 !== r1 || nc1 !== c1) {
        r0 = nr0;
        c0 = nc0;
        r1 = nr1;
        c1 = nc1;
        grew = true;
      }
    }
  }
  return { r0, c0, r1, c1 };
}

// Quantas células de origem estão dentro do retângulo (já fechado).
export function cellsInRect(blocks: TextBlock[], bounds: Bounds, rect: GridRect): number {
  return anchors(blocks, bounds).filter((a) => a.row >= rect.r0 && a.row <= rect.r1 && a.col >= rect.c0 && a.col <= rect.c1).length;
}

export function mergeCells(blocks: TextBlock[], bounds: Bounds, rect: GridRect): TextBlock[] | null {
  const list = anchors(blocks, bounds);
  const { r0, c0, r1, c1 } = closedRect(blocks, bounds, rect);
  const inside = list.filter((a) => a.row >= r0 && a.row <= r1 && a.col >= c0 && a.col <= c1).sort(byPosition);
  const target = inside.find((a) => a.row === r0 && a.col === c0);
  if (!target || inside.length < 2) return null;
  // Imagem não se junta com texto nem com outra imagem: a mesclagem recusaria, em vez de perder conteúdo.
  const atoms = inside.filter((a) => a.block.atom);
  const texts = inside.filter((a) => !a.block.atom && blockText(a.block));
  if (atoms.length > 1 || (atoms.length === 1 && texts.length > 0)) return null;
  let block: TextBlock;
  if (atoms.length === 1) {
    block = atoms[0].block;
  } else {
    let runs: Run[] = [];
    for (const a of inside) {
      if (!blockText(a.block)) continue;
      if (runs.length) runs.push({ text: " ", marks: [] });
      runs = runs.concat(a.block.runs);
    }
    block = { ...target.block, runs: normalizeRuns(runs) };
  }
  const merged: Anchor = {
    block,
    row: r0,
    col: c0,
    rowSpan: r1 - r0 + 1,
    colSpan: c1 - c0 + 1,
  };
  const others = list.filter((a) => !inside.includes(a));
  return write(blocks, bounds, [...others, merged]);
}

// Desfaz uma mesclagem: a célula de origem volta a ter 1x1 e as posições que ela cobria viram células vazias.
export function splitCell(blocks: TextBlock[], bounds: Bounds, row: number, col: number): TextBlock[] {
  const list = anchors(blocks, bounds);
  const target = list.find((a) => a.row === row && a.col === col);
  if (!target || (target.rowSpan === 1 && target.colSpan === 1)) return blocks;
  const fresh: Anchor[] = [];
  for (let r = row; r < row + target.rowSpan; r += 1) {
    for (let c = col; c < col + target.colSpan; c += 1) {
      if (r === row && c === col) continue;
      fresh.push({ block: emptyCell(r, c), row: r, col: c, rowSpan: 1, colSpan: 1 });
    }
  }
  const next = list.map((a) => (a === target ? { ...a, rowSpan: 1, colSpan: 1 } : a));
  return write(blocks, bounds, [...next, ...fresh]);
}

// ---------- grade interna ----------

function byPosition(a: Anchor, b: Anchor): number {
  return a.row - b.row || a.col - b.col;
}

function anchors(blocks: TextBlock[], bounds: Bounds): Anchor[] {
  const out: Anchor[] = [];
  for (let index = bounds.start; index < bounds.end; index += 1) {
    const block = blocks[index];
    const { rowSpan, colSpan } = cellSpan(block);
    out.push({ block, row: block.table!.row, col: block.table!.col, rowSpan, colSpan });
  }
  return out;
}

function dims(list: Anchor[]): { rows: number; cols: number } {
  let rows = 0;
  let cols = 0;
  for (const a of list) {
    rows = Math.max(rows, a.row + a.rowSpan);
    cols = Math.max(cols, a.col + a.colSpan);
  }
  return { rows, cols };
}

// Grava as células de volta no lugar da tabela, ordenadas por linha e coluna.
function write(blocks: TextBlock[], bounds: Bounds, list: Anchor[]): TextBlock[] {
  const cells = [...list].sort(byPosition).map((a) => {
    const table: NonNullable<TextBlock["table"]> = { row: a.row, col: a.col };
    if (a.rowSpan > 1) table.rowspan = a.rowSpan;
    if (a.colSpan > 1) table.colspan = a.colSpan;
    return { ...a.block, table };
  });
  return [...blocks.slice(0, bounds.start), ...cells, ...blocks.slice(bounds.end)];
}

function covered(list: Anchor[]): Set<string> {
  const out = new Set<string>();
  for (const a of list) {
    for (let r = a.row; r < a.row + a.rowSpan; r += 1) for (let c = a.col; c < a.col + a.colSpan; c += 1) out.add(`${r},${c}`);
  }
  return out;
}

// Insere uma linha ("row") ou coluna ("col") na posição `at`. Mesclagens que atravessam a posição crescem.
function insertLine(blocks: TextBlock[], bounds: Bounds, axis: "row" | "col", at: number): TextBlock[] {
  const shifted = anchors(blocks, bounds).map((a) => {
    const pos = axis === "row" ? a.row : a.col;
    const span = axis === "row" ? a.rowSpan : a.colSpan;
    if (pos >= at) return axis === "row" ? { ...a, row: a.row + 1 } : { ...a, col: a.col + 1 };
    if (pos < at && pos + span > at) return axis === "row" ? { ...a, rowSpan: a.rowSpan + 1 } : { ...a, colSpan: a.colSpan + 1 };
    return a;
  });
  const size = dims(shifted);
  const taken = covered(shifted);
  const fresh: Anchor[] = [];
  if (axis === "row") {
    for (let c = 0; c < size.cols; c += 1) if (!taken.has(`${at},${c}`)) fresh.push({ block: emptyCell(at, c), row: at, col: c, rowSpan: 1, colSpan: 1 });
  } else {
    for (let r = 0; r < size.rows; r += 1) if (!taken.has(`${r},${at}`)) fresh.push({ block: emptyCell(r, at), row: r, col: at, rowSpan: 1, colSpan: 1 });
  }
  return write(blocks, bounds, [...shifted, ...fresh]);
}

// Remove a linha ou coluna `index`. Uma célula de origem nessa linha passa a começar na seguinte, se restar algo.
function deleteLine(blocks: TextBlock[], bounds: Bounds, axis: "row" | "col", index: number): TextBlock[] {
  const list: Anchor[] = [];
  for (const a of anchors(blocks, bounds)) {
    const pos = axis === "row" ? a.row : a.col;
    const span = axis === "row" ? a.rowSpan : a.colSpan;
    if (pos === index) {
      if (span <= 1) continue;
      list.push(axis === "row" ? { ...a, rowSpan: span - 1 } : { ...a, colSpan: span - 1 });
    } else if (pos < index && pos + span > index) {
      list.push(axis === "row" ? { ...a, rowSpan: span - 1 } : { ...a, colSpan: span - 1 });
    } else if (pos > index) {
      list.push(axis === "row" ? { ...a, row: a.row - 1 } : { ...a, col: a.col - 1 });
    } else {
      list.push(a);
    }
  }
  return write(blocks, bounds, list);
}
