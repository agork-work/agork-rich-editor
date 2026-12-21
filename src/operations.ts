import {
  blockText,
  isCollapsed,
  normalizeRuns,
  orderedRange,
  sliceRuns,
  type Doc,
  type EditorState,
  type Mark,
  type Position,
  type Run,
  type Selection,
  type TextBlock,
} from "./model";
import { serializeDocument } from "./document";

// Operações de edição. Cada uma recebe um estado e devolve um novo estado, com o histórico atualizado.
// Só as operações que mudam o documento entram no histórico.

import {
  cellIndex as findCell,
  cellSpan,
  closedRect,
  createTable,
  type GridRect,
  deleteColumn as dropColumn,
  deleteRow as dropRow,
  insertColumnAfter,
  insertColumnBefore,
  insertRowAfter,
  insertRowBefore,
  mergeCells,
  spanAt,
  splitCell,
  tableBounds,
  tableSize,
} from "./table";

const HISTORY_LIMIT = 200;

type GraphemeSegmenter = { segment: (input: string) => Iterable<{ segment: string; index: number }> };
const Segmenter = (Intl as unknown as {
  Segmenter?: new (locale?: string, options?: { granularity: "grapheme" }) => GraphemeSegmenter;
}).Segmenter;

function previousGraphemeStart(text: string, offset: number): number {
  const prefix = text.slice(0, offset);
  if (Segmenter) {
    let start = 0;
    for (const part of new Segmenter(undefined, { granularity: "grapheme" }).segment(prefix)) start = part.index;
    return start;
  }
  const codePoint = prefix.codePointAt(prefix.length - 1);
  return Math.max(0, prefix.length - (codePoint !== undefined && codePoint > 0xffff ? 2 : 1));
}

function nextGraphemeEnd(text: string, offset: number): number {
  const suffix = text.slice(offset);
  if (Segmenter) {
    const first = new Segmenter(undefined, { granularity: "grapheme" }).segment(suffix)[Symbol.iterator]().next();
    if (!first.done) return offset + first.value.segment.length;
  }
  const codePoint = suffix.codePointAt(0);
  return offset + (codePoint !== undefined && codePoint > 0xffff ? 2 : 1);
}

function commit(state: EditorState, doc: Doc, selection: Selection, typing = false): EditorState {
  // Digitação seguida continua o mesmo passo de desfazer; outras operações abrem um novo.
  const continues = typing && state.coalesce;
  const undo = continues ? state.undo : [...state.undo, state.doc].slice(-HISTORY_LIMIT);
  return { doc, selection, undo, redo: [], coalesce: typing };
}

function withSelection(state: EditorState, selection: Selection): EditorState {
  return { ...state, selection, coalesce: false };
}

function setBlocks(doc: Doc, index: number, blocks: TextBlock[]): Doc {
  return { blocks: [...doc.blocks.slice(0, index), ...blocks, ...doc.blocks.slice(index + 1)] };
}

const point = (block: number, offset: number): Position => ({ block, offset });
const caret = (position: Position): Selection => ({ anchor: position, focus: position });

// Apaga o conteúdo da seleção e devolve o documento e a posição resultante.
function deleteRange(doc: Doc, selection: Selection): { doc: Doc; at: Position } {
  if (isCollapsed(selection)) return { doc, at: selection.anchor };
  const { start, end } = orderedRange(selection);
  const first = doc.blocks[start.block];
  const last = doc.blocks[end.block];
  const merged: TextBlock = {
    ...first,
    runs: normalizeRuns([...sliceRuns(first.runs, 0, start.offset), ...sliceRuns(last.runs, end.offset, blockText(last).length)]),
  };
  const next = doc.blocks.slice(0, start.block).concat([merged], doc.blocks.slice(end.block + 1));
  return { doc: { blocks: next }, at: start };
}

export function insertText(state: EditorState, text: string): EditorState {
  // Bloco atômico não recebe texto: o caret fica no bloco e a digitação não altera o bloco.
  if (state.doc.blocks[state.selection.focus.block]?.kind === "atom") return state;
  const { doc, at } = deleteRange(state.doc, state.selection);
  const block = doc.blocks[at.block];
  const marks = marksAt(block, at.offset);
  const runs = normalizeRuns([
    ...sliceRuns(block.runs, 0, at.offset),
    { text, marks },
    ...sliceRuns(block.runs, at.offset, blockText(block).length),
  ]);
  const nextDoc = setBlocks(doc, at.block, [{ ...block, runs }]);
  return commit(state, nextDoc, caret(point(at.block, at.offset + text.length)), true);
}

// Marcas de um caractere antes da posição (para o texto digitado herdar o formato).
function marksAt(block: TextBlock, offset: number): Mark[] {
  let cursor = 0;
  let before: Mark[] = [];
  for (const run of block.runs) {
    if (cursor < offset) before = run.marks;
    cursor += run.text.length;
    if (cursor >= offset) break;
  }
  return [...before];
}

// Enter num item vazio de lista ou citação sai do contêiner, como nos editores comuns.
function leaveContainer(state: EditorState): EditorState | null {
  const { block, offset } = state.selection.anchor;
  const current = state.doc.blocks[block];
  if (!isCollapsed(state.selection) || blockText(current).length > 0) return null;
  if (!current.list && !current.quote && !current.callout) return null;
  // Item de lista dentro de citação: Enter vazio sai só da lista e continua na citação.
  if (current.list) {
    const { list: _list, ...rest } = current;
    void _list;
    void offset;
    return commit(state, setBlocks(state.doc, block, [rest]), caret(point(block, 0)));
  }
  // Linha vazia de citação ou callout: Enter sai do contêiner (num callout, o segundo Enter vazio fecha a caixa).
  const { quote: _quote, callout: _callout, ...plain } = current;
  void _quote;
  void _callout;
  void offset;
  return commit(state, setBlocks(state.doc, block, [plain]), caret(point(block, 0)));
}

export function splitBlock(state: EditorState): EditorState {
  const left = leaveContainer(state);
  if (left) return left;
  const { doc, at } = deleteRange(state.doc, state.selection);
  const block = doc.blocks[at.block];
  const length = blockText(block).length;
  if (block.kind === "code") {
    const runs = normalizeRuns([
      ...sliceRuns(block.runs, 0, at.offset),
      { text: "\n", marks: [] },
      ...sliceRuns(block.runs, at.offset, length),
    ]);
    const nextDoc = setBlocks(doc, at.block, [{ ...block, runs }]);
    return commit(state, nextDoc, caret(point(at.block, at.offset + 1)));
  }
  const head: TextBlock = { ...block, runs: sliceRuns(block.runs, 0, at.offset) };
  // Título e tipos de lista voltam a parágrafo ao dividir; o resto continua do mesmo tipo.
  // O novo bloco continua o mesmo contêiner (item de lista, citação, callout ou coluna).
  const tail: TextBlock = { kind: "paragraph", runs: sliceRuns(block.runs, at.offset, length), align: block.align, indent: block.indent, list: block.list ? { type: block.list.type } : undefined, quote: block.quote, callout: block.callout, column: block.column };
  const nextDoc = setBlocks(doc, at.block, [head, tail]);
  return commit(state, nextDoc, caret(point(at.block + 1, 0)));
}

export function deleteBackward(state: EditorState): EditorState {
  if (!isCollapsed(state.selection)) {
    const { doc, at } = deleteRange(state.doc, state.selection);
    return commit(state, doc, caret(at));
  }
  const { block, offset } = state.selection.anchor;
  if (offset > 0) {
    const current = state.doc.blocks[block];
    const start = previousGraphemeStart(blockText(current), offset);
    const runs = normalizeRuns([...sliceRuns(current.runs, 0, start), ...sliceRuns(current.runs, offset, blockText(current).length)]);
    return commit(state, setBlocks(state.doc, block, [{ ...current, runs }]), caret(point(block, start)));
  }
  // No início de um item de lista ou citação, Backspace tira o bloco do contêiner (não junta).
  // Dentro de um callout, Backspace no início de uma linha junta com a linha de cima (como num texto);
  // só a primeira linha da caixa sai do callout.
  const here = state.doc.blocks[block];
  const insideCallout = Boolean(here.callout) && state.doc.blocks[block - 1]?.callout !== undefined;
  if (here.list || here.quote || (here.callout && !insideCallout) || here.column) {
    const { list: _list, quote: _quote, callout: _callout, ...plain } = here;
    void _list;
    void _quote;
    void _callout;
    return commit(state, setBlocks(state.doc, block, [plain]), caret(point(block, 0)));
  }
  if (block === 0) return state;
  // Bloco atômico antes (botão, imagem, lembrete…): Backspace remove o bloco atômico, não junta.
  if (state.doc.blocks[block - 1].atom) {
    const blocks = state.doc.blocks.filter((_, position) => position !== block - 1);
    return commit(state, { blocks }, caret(point(block - 1, 0)));
  }
  // No início de um bloco: junta com o anterior.
  const previous = state.doc.blocks[block - 1];
  const current = state.doc.blocks[block];
  const joinAt = blockText(previous).length;
  const merged: TextBlock = { ...previous, runs: normalizeRuns([...previous.runs, ...current.runs]) };
  const nextDoc = { blocks: [...state.doc.blocks.slice(0, block - 1), merged, ...state.doc.blocks.slice(block + 1)] };
  return commit(state, nextDoc, caret(point(block - 1, joinAt)));
}

export function deleteForward(state: EditorState): EditorState {
  if (!isCollapsed(state.selection)) return deleteBackward(state);
  const { block, offset } = state.selection.anchor;
  const current = state.doc.blocks[block];
  if (offset < blockText(current).length) {
    const end = nextGraphemeEnd(blockText(current), offset);
    const runs = normalizeRuns([...sliceRuns(current.runs, 0, offset), ...sliceRuns(current.runs, end, blockText(current).length)]);
    return commit(state, setBlocks(state.doc, block, [{ ...current, runs }]), caret(point(block, offset)));
  }
  if (block >= state.doc.blocks.length - 1) return state;
  // Delete antes de um bloco atômico remove o bloco atômico.
  if (state.doc.blocks[block + 1].atom) {
    const blocks = state.doc.blocks.filter((_, position) => position !== block + 1);
    return commit(state, { blocks }, caret(point(block, offset)));
  }
  const next = state.doc.blocks[block + 1];
  const merged: TextBlock = { ...current, runs: normalizeRuns([...current.runs, ...next.runs]) };
  const nextDoc = { blocks: [...state.doc.blocks.slice(0, block), merged, ...state.doc.blocks.slice(block + 2)] };
  return commit(state, nextDoc, caret(point(block, offset)));
}

// Liga ou desliga uma marca na seleção. Se a faixa inteira já tem a marca, remove; senão, aplica.
export function toggleMark(state: EditorState, mark: Mark): EditorState {
  if (isCollapsed(state.selection)) return state;
  const { start, end } = orderedRange(state.selection);
  const blocks = state.doc.blocks.map((block, index) => {
    if (index < start.block || index > end.block) return block;
    const from = index === start.block ? start.offset : 0;
    const to = index === end.block ? end.offset : blockText(block).length;
    return { ...block, runs: applyMarkToRange(block.runs, from, to, mark) };
  });
  return commit(state, { blocks }, state.selection);
}


function applyMarkToRange(runs: Run[], from: number, to: number, mark: Mark): Run[] {
  const key = JSON.stringify(mark);
  const has = (marks: Mark[]) => marks.some((item) => JSON.stringify(item) === key);
  // Decide pela faixa inteira: se todo caractere coberto já tem a marca, remove; senão, aplica.
  let allHave = true;
  let cursor = 0;
  for (const run of runs) {
    const start = cursor;
    const end = cursor + run.text.length;
    cursor = end;
    if (Math.max(from, start) < Math.min(to, end) && !has(run.marks)) allHave = false;
  }
  const out: Run[] = [];
  cursor = 0;
  for (const run of runs) {
    const start = cursor;
    const length = run.text.length;
    cursor += length;
    const clamp = (value: number) => Math.max(0, Math.min(length, value));
    const cuts = [...new Set([0, length, clamp(from - start), clamp(to - start)])].sort((x, y) => x - y);
    const base = run.marks.filter((item) => JSON.stringify(item) !== key);
    for (let index = 0; index < cuts.length - 1; index += 1) {
      const a = cuts[index];
      const b = cuts[index + 1];
      if (a === b) continue;
      const inside = start + a >= from && start + b <= to;
      const marks = inside ? (allHave ? base : [...base, mark]) : run.marks;
      out.push({ text: run.text.slice(a, b), marks });
    }
  }
  return normalizeRuns(out);
}

// Muda o tipo do bloco (parágrafo, títulos). Não altera o texto.
export function setBlockKind(state: EditorState, kind: TextBlock["kind"], level?: number): EditorState {
  const { start, end } = orderedRange(state.selection);
  const blocks = state.doc.blocks.map((block, index) =>
    index >= start.block && index <= end.block ? { ...block, kind, level: kind === "heading" ? level ?? 1 : undefined } : block,
  );
  return commit(state, { blocks }, state.selection);
}

export function setSelection(state: EditorState, selection: Selection): EditorState {
  return withSelection(state, selection);
}

export function undo(state: EditorState): EditorState {
  const previous = state.undo[state.undo.length - 1];
  if (!previous) return state;
  return { doc: previous, selection: clampSelection(previous, state.selection), undo: state.undo.slice(0, -1), redo: [...state.redo, state.doc] };
}

export function redo(state: EditorState): EditorState {
  const next = state.redo[state.redo.length - 1];
  if (!next) return state;
  return { doc: next, selection: clampSelection(next, state.selection), undo: [...state.undo, state.doc], redo: state.redo.slice(0, -1) };
}

// Mantém a seleção dentro do documento depois de desfazer ou refazer.
function clampSelection(doc: Doc, selection: Selection): Selection {
  const clamp = (position: Position): Position => {
    const block = Math.min(position.block, doc.blocks.length - 1);
    const length = blockText(doc.blocks[block]).length;
    return { block, offset: Math.min(position.offset, length) };
  };
  return { anchor: clamp(selection.anchor), focus: clamp(selection.focus) };
}


// Altera atributos de bloco (tipo, lista, citação, alinhamento, recuo, callout…) nos blocos da seleção.
// Um valor `undefined` remove o atributo. Não altera o texto.
export function patchBlocks(state: EditorState, patch: Partial<TextBlock>): EditorState {
  const { start, end } = orderedRange(state.selection);
  const blocks = state.doc.blocks.map((block, index) => {
    if (index < start.block || index > end.block) return block;
    const next: TextBlock = { ...block, ...patch };
    for (const key of Object.keys(patch) as Array<keyof TextBlock>) {
      if (patch[key] === undefined) delete next[key];
    }
    return next;
  });
  return commit(state, { blocks }, state.selection);
}

// Insere um bloco logo depois do bloco do cursor e posiciona o cursor nele.
export function insertBlockAfterCaret(state: EditorState, block: TextBlock, cursor = 0): EditorState {
  // Dentro de uma tabela, o bloco vai depois da tabela inteira (não entre as células).
  const current = state.selection.focus.block;
  const bounds = tableBounds(state.doc.blocks, current);
  const index = bounds ? bounds.end - 1 : current;
  const blocks = [...state.doc.blocks.slice(0, index + 1), block, ...state.doc.blocks.slice(index + 1)];
  return commit(state, { blocks }, caret(point(index + 1, cursor)));
}

// Trecho "/termo" logo antes do cursor, quando o cursor está num bloco de texto. Null se não houver.
export function slashQuery(state: EditorState): { query: string; from: number; to: number } | null {
  if (!isCollapsed(state.selection)) return null;
  const { block, offset } = state.selection.anchor;
  const text = blockText(state.doc.blocks[block]).slice(0, offset);
  const match = text.match(/(?:^|\s)\/([\p{L}\p{N} -]*)$/u);
  if (!match) return null;
  return { query: match[1].trim().toLocaleLowerCase(), from: offset - match[1].length - 1, to: offset };
}

// Apaga um intervalo dentro do mesmo bloco (usado para remover o "/termo" antes de inserir).
export function deleteInBlock(state: EditorState, from: number, to: number): EditorState {
  const { block } = state.selection.anchor;
  const current = state.doc.blocks[block];
  const runs = normalizeRuns([...sliceRuns(current.runs, 0, from), ...sliceRuns(current.runs, to, blockText(current).length)]);
  return commit(state, setBlocks(state.doc, block, [{ ...current, runs }]), caret(point(block, from)));
}

// Remove um bloco inteiro (ex.: "Excluir" no menu da alça); se for célula, remove a tabela inteira.
// Sempre fica pelo menos um bloco.
export function removeBlock(state: EditorState, index: number): EditorState {
  const { blocks } = state.doc;
  if (index < 0 || index >= blocks.length) return state;
  const unit = blockUnit(blocks, index);
  const rest = [...blocks.slice(0, unit.start), ...blocks.slice(unit.end)];
  if (rest.length === 0) return commit(state, { blocks: [{ kind: "paragraph", runs: [] }] }, caret(point(0, 0)));
  const fenced = separateTables(rest, unit.start);
  const target = Math.min(unit.start + fenced.shift, fenced.blocks.length - 1);
  return commit(state, { blocks: fenced.blocks }, caret(point(target, 0)));
}

// ---------- blocos inteiros (alça de bloco) ----------
// A alça trabalha sobre a "unidade" do bloco: a tabela inteira se o bloco é célula; senão o próprio bloco.
// Assim uma tabela nunca é partida ao mover, copiar, duplicar ou excluir.

// Faixa [start, end) da unidade que contém `index`.
export function blockUnit(blocks: TextBlock[], index: number): { start: number; end: number } {
  return tableBounds(blocks, index) ?? { start: index, end: index + 1 };
}

// Um gap dentro de uma tabela (entre duas células) vai para a borda mais próxima dela.
function gapOutsideTable(blocks: TextBlock[], gap: number): number {
  if (gap <= 0 || gap >= blocks.length) return gap;
  const bounds = tableBounds(blocks, gap);
  if (!bounds || bounds.start === gap) return gap;
  return gap - bounds.start <= bounds.end - gap ? bounds.start : bounds.end;
}

// Duas tabelas encostadas viram uma só no Markdown (células consecutivas). Um parágrafo vazio separa
// cada tabela que começaria logo depois de outra. `shift` conta quantos entraram até `index`.
function separateTables(blocks: TextBlock[], index: number): { blocks: TextBlock[]; shift: number } {
  const out: TextBlock[] = [];
  let shift = 0;
  blocks.forEach((block, position) => {
    const startsTable = block.table?.row === 0 && block.table?.col === 0;
    if (startsTable && position > 0 && blocks[position - 1].table) {
      out.push({ kind: "paragraph", runs: [] });
      if (position <= index) shift += 1;
    }
    out.push(block);
  });
  return { blocks: out, shift };
}

// Move a unidade do bloco `from` para o gap `to`: o gap é o índice de inserção nos blocos atuais
// (0..n; entra antes do bloco `to`). Gap dentro de outra tabela vai para a borda mais próxima dela.
// Soltar dentro da própria unidade, ou logo antes/depois dela, não muda nada: devolve o mesmo estado.
// O cursor vai para o início do bloco movido. Listas, citações etc. mantêm seus atributos ao mudar de lugar.
export function moveBlock(state: EditorState, from: number, to: number): EditorState {
  const { blocks } = state.doc;
  if (from < 0 || from >= blocks.length) return state;
  const unit = blockUnit(blocks, from);
  const gap = gapOutsideTable(blocks, Math.max(0, Math.min(blocks.length, to)));
  if (gap >= unit.start && gap <= unit.end) return state;
  const moved = blocks.slice(unit.start, unit.end);
  const rest = [...blocks.slice(0, unit.start), ...blocks.slice(unit.end)];
  const at = gap >= unit.end ? gap - moved.length : gap;
  const fenced = separateTables([...rest.slice(0, at), ...moved, ...rest.slice(at)], at);
  return commit(state, { blocks: fenced.blocks }, caret(point(at + fenced.shift, 0)));
}

// Insere uma cópia da unidade logo abaixo dela; o cursor vai para a cópia.
export function duplicateBlock(state: EditorState, index: number): EditorState {
  const { blocks } = state.doc;
  if (index < 0 || index >= blocks.length) return state;
  const unit = blockUnit(blocks, index);
  const copy = JSON.parse(JSON.stringify(blocks.slice(unit.start, unit.end))) as TextBlock[];
  const fenced = separateTables([...blocks.slice(0, unit.end), ...copy, ...blocks.slice(unit.end)], unit.end);
  return commit(state, { blocks: fenced.blocks }, caret(point(unit.end + fenced.shift, 0)));
}

// Insere um parágrafo vazio logo abaixo da unidade e posiciona o cursor nele.
export function insertParagraphBelow(state: EditorState, index: number): EditorState {
  const { blocks } = state.doc;
  if (index < 0 || index >= blocks.length) return state;
  const unit = blockUnit(blocks, index);
  const blank: TextBlock = { kind: "paragraph", runs: [] };
  return commit(state, { blocks: [...blocks.slice(0, unit.end), blank, ...blocks.slice(unit.end)] }, caret(point(unit.end, 0)));
}

// Markdown da unidade do bloco (o bloco, ou a tabela inteira), gravado como no documento inteiro.
export function blockMarkdown(doc: Doc, index: number): string {
  const unit = blockUnit(doc.blocks, index);
  return serializeDocument({ blocks: doc.blocks.slice(unit.start, unit.end) });
}

// Todas as ocorrências de um texto, com posições de bloco e caractere. Sem diferenciar maiúsculas por padrão.
export function findInDoc(state: EditorState, query: string, caseSensitive = false): Array<{ block: number; from: number; to: number }> {
  if (!query) return [];
  const found: Array<{ block: number; from: number; to: number }> = [];
  const needle = caseSensitive ? query : query.toLocaleLowerCase();
  state.doc.blocks.forEach((block, index) => {
    const text = caseSensitive ? blockText(block) : blockText(block).toLocaleLowerCase();
    let at = text.indexOf(needle);
    while (at >= 0) {
      found.push({ block: index, from: at, to: at + needle.length });
      at = text.indexOf(needle, at + needle.length);
    }
  });
  return found;
}

// Marcas do caractere na posição `offset` (o trecho que está sendo substituído).
function marksOfCharAt(block: TextBlock, offset: number): Mark[] {
  let cursor = 0;
  for (const run of block.runs) {
    if (offset >= cursor && offset < cursor + run.text.length) return [...run.marks];
    cursor += run.text.length;
  }
  return [];
}

// Substitui um intervalo encontrado por findInDoc. O texto novo herda as marcas do trecho substituído.
export function replaceMatch(state: EditorState, match: { block: number; from: number; to: number }, replacement: string): EditorState {
  const block = state.doc.blocks[match.block];
  const marks = marksOfCharAt(block, match.from);
  const runs = normalizeRuns([
    ...sliceRuns(block.runs, 0, match.from),
    { text: replacement, marks },
    ...sliceRuns(block.runs, match.to, blockText(block).length),
  ]);
  const blocks = state.doc.blocks.map((item, index) => (index === match.block ? { ...item, runs } : item));
  return commit(state, { blocks }, caret(point(match.block, match.from + replacement.length)));
}

// ---------- tabelas ----------

// Cursor numa célula de tabela: (linha, coluna) do bloco do cursor, ou null.
function cursorCell(state: EditorState): { row: number; col: number } | null {
  const cell = state.doc.blocks[state.selection.focus.block]?.table;
  return cell ?? null;
}

function withBlocks(state: EditorState, blocks: TextBlock[], cursor: Position): EditorState {
  return commit(state, { blocks: blocks.length ? blocks : [{ kind: "paragraph", runs: [] }] }, caret(cursor));
}

// Insere uma tabela logo depois do bloco do cursor; o cursor vai para a primeira célula.
export function insertTable(state: EditorState, rows = 2, cols = 2): EditorState {
  const index = state.selection.focus.block;
  const table = createTable(rows, cols);
  const current = state.doc.blocks[index];
  // Num parágrafo vazio, a tabela substitui o parágrafo (como nos editores comuns).
  const empty = blockText(current).length === 0 && current.kind === "paragraph" && !current.list && !current.quote && !current.callout && !current.column && !current.table;
  const head = empty ? state.doc.blocks.slice(0, index) : state.doc.blocks.slice(0, index + 1);
  const blocks = [...head, ...table, ...state.doc.blocks.slice(index + 1)];
  return withBlocks(state, blocks, point(head.length, 0));
}

export function addTableRow(state: EditorState): EditorState {
  const cell = cursorCell(state);
  if (!cell) return state;
  const bounds = tableBounds(state.doc.blocks, state.selection.focus.block)!;
  const blocks = insertRowAfter(state.doc.blocks, bounds, cell.row);
  return withBlocks(state, blocks, point(findCell(blocks, cell.row + 1, 0), 0));
}

export function addTableColumn(state: EditorState): EditorState {
  const cell = cursorCell(state);
  if (!cell) return state;
  const bounds = tableBounds(state.doc.blocks, state.selection.focus.block)!;
  const blocks = insertColumnAfter(state.doc.blocks, bounds, cell.col);
  return withBlocks(state, blocks, point(findCell(blocks, cell.row, cell.col + 1), 0));
}

export function removeTableRow(state: EditorState): EditorState {
  const cell = cursorCell(state);
  if (!cell) return state;
  const bounds = tableBounds(state.doc.blocks, state.selection.focus.block)!;
  const blocks = dropRow(state.doc.blocks, bounds, cell.row);
  const at = Math.min(cell.row, tableSize(state.doc.blocks, bounds).rows - 2);
  return withBlocks(state, blocks, point(Math.max(0, findCell(blocks, Math.max(at, 0), 0)), 0));
}

export function removeTableColumn(state: EditorState): EditorState {
  const cell = cursorCell(state);
  if (!cell) return state;
  const bounds = tableBounds(state.doc.blocks, state.selection.focus.block)!;
  const blocks = dropColumn(state.doc.blocks, bounds, cell.col);
  const at = Math.min(cell.col, tableSize(state.doc.blocks, bounds).cols - 2);
  return withBlocks(state, blocks, point(Math.max(0, findCell(blocks, cell.row, Math.max(at, 0))), 0));
}

// Insere linha ou coluna em relação ao índice dado (usado pelas alças de tabela). O cursor vai para a nova.
export function tableInsert(state: EditorState, kind: "row" | "column", index: number, before: boolean): EditorState {
  const current = state.selection.focus.block;
  const bounds = tableBounds(state.doc.blocks, current);
  if (!bounds) return state;
  const blocks = kind === "row"
    ? before ? insertRowBefore(state.doc.blocks, bounds, index) : insertRowAfter(state.doc.blocks, bounds, index)
    : before ? insertColumnBefore(state.doc.blocks, bounds, index) : insertColumnAfter(state.doc.blocks, bounds, index);
  const target = kind === "row" ? (before ? index : index + 1) : index;
  const col = kind === "row" ? 0 : before ? index : index + 1;
  const row = kind === "row" ? target : cursorCell(state)?.row ?? 0;
  return withBlocks(state, blocks, point(findCell(blocks, row, col), 0));
}

// Remove a linha ou coluna `index` da tabela do cursor.
export function tableRemove(state: EditorState, kind: "row" | "column", index: number): EditorState {
  const current = state.selection.focus.block;
  const bounds = tableBounds(state.doc.blocks, current);
  if (!bounds) return state;
  const blocks = kind === "row" ? dropRow(state.doc.blocks, bounds, index) : dropColumn(state.doc.blocks, bounds, index);
  const first = blocks.find((block) => block.table);
  const at = first ? blocks.indexOf(first) : 0;
  return withBlocks(state, blocks, point(at, 0));
}

// Mescla a célula do cursor com a vizinha à direita ou abaixo (e o que mais o retângulo tocar).
// O cursor vai para a célula mesclada. Sem vizinha ou sem efeito, devolve o estado sem mudança.
export function mergeCellWith(state: EditorState, direction: "right" | "down"): EditorState {
  const index = state.selection.focus.block;
  const blocks = state.doc.blocks;
  const bounds = tableBounds(blocks, index);
  const cell = blocks[index]?.table;
  if (!bounds || !cell) return state;
  const { rowSpan, colSpan } = cellSpan(blocks[index]);
  const r0 = cell.row;
  const c0 = cell.col;
  const r1 = r0 + rowSpan - 1;
  const c1 = c0 + colSpan - 1;
  const probe = direction === "right" ? spanAt(blocks, bounds, r0, c1 + 1) : spanAt(blocks, bounds, r1 + 1, c0);
  if (!probe) return state;
  const rect = {
    r0: Math.min(r0, probe.row),
    c0: Math.min(c0, probe.col),
    r1: Math.max(r1, probe.row + probe.rowSpan - 1),
    c1: Math.max(c1, probe.col + probe.colSpan - 1),
  };
  const next = mergeCells(blocks, bounds, rect);
  if (!next) return state;
  return withBlocks(state, next, point(findCell(next, rect.r0, rect.c0), 0));
}

// Mescla um retângulo da grade (seleção de células com o mouse). O cursor vai para a célula resultante.
export function mergeRectAt(state: EditorState, rect: GridRect): EditorState {
  const index = state.selection.focus.block;
  const blocks = state.doc.blocks;
  const bounds = tableBounds(blocks, index);
  if (!bounds) return state;
  const closed = closedRect(blocks, bounds, rect);
  const next = mergeCells(blocks, bounds, closed);
  if (!next) return state;
  return withBlocks(state, next, point(findCell(next, closed.r0, closed.c0), 0));
}

// Muda a largura de uma coluna (axis "col") ou a altura de uma linha ("row") da tabela do cursor.
// `px` null volta ao tamanho automático. `start` abre um passo novo de desfazer; os movimentos seguintes
// do mesmo arrasto (start falso) entram no mesmo passo.
export function setTableLineSize(state: EditorState, axis: "row" | "col", index: number, px: number | null, start = true): EditorState {
  const bounds = tableBounds(state.doc.blocks, state.selection.focus.block);
  if (!bounds) return state;
  const blocks = state.doc.blocks.map((block, i) => {
    if (i < bounds.start || i >= bounds.end || !block.table) return block;
    const hit = axis === "col" ? block.table.col === index : block.table.row === index;
    if (!hit) return block;
    const table = { ...block.table };
    const key = axis === "col" ? "width" : "height";
    if (px === null) delete table[key];
    else table[key] = px;
    return { ...block, table };
  });
  const next = commit(state, { blocks }, state.selection, !start);
  return start ? { ...next, coalesce: true } : next;
}

// Separa a célula mesclada do cursor de volta em células 1x1. Sem mesclagem, devolve o estado sem mudança.
export function splitCellAtCursor(state: EditorState): EditorState {
  const index = state.selection.focus.block;
  const blocks = state.doc.blocks;
  const bounds = tableBounds(blocks, index);
  const cell = blocks[index]?.table;
  if (!bounds || !cell) return state;
  const next = splitCell(blocks, bounds, cell.row, cell.col);
  if (next === blocks) return state;
  return withBlocks(state, next, point(findCell(next, cell.row, cell.col), 0));
}

// Tab e Shift+Tab: vai para a célula seguinte (ou anterior) da mesma tabela. Devolve null fora de tabela.
export function moveToCell(state: EditorState, backwards: boolean): EditorState | null {
  const current = state.selection.focus.block;
  const bounds = tableBounds(state.doc.blocks, current);
  if (!bounds) return null;
  const next = backwards ? current - 1 : current + 1;
  if (next < bounds.start) return state;
  // Tab na última célula cria uma linha nova embaixo e vai para a primeira célula dela.
  if (next >= bounds.end) {
    if (backwards) return state;
    const { rows } = tableSize(state.doc.blocks, bounds);
    const blocks = insertRowAfter(state.doc.blocks, bounds, rows - 1);
    return withBlocks(state, blocks, point(findCell(blocks, rows, 0), 0));
  }
  return setSelection(state, caret(point(next, 0)));
}

// Atualiza os atributos de um bloco atômico (ex.: legenda, endereço, data de um lembrete).
export function setAtomAttrs(state: EditorState, index: number, attrs: Record<string, string | number | null>): EditorState {
  const block = state.doc.blocks[index];
  if (!block?.atom) return state;
  const next = { ...block, atom: { ...block.atom, attrs: { ...block.atom.attrs, ...attrs } } };
  return commit(state, setBlocks(state.doc, index, [next]), state.selection);
}

// Insere um bloco atômico depois do bloco do cursor. Dentro de tabela, o bloco vai para a própria célula
// (se ela estiver vazia) ou para uma linha nova logo abaixo, na mesma coluna.
export function insertAtomAfterCaret(state: EditorState, atom: NonNullable<TextBlock["atom"]>): EditorState {
  const current = state.selection.focus.block;
  const bounds = tableBounds(state.doc.blocks, current);
  if (bounds) return insertAtomInCell(state, bounds, atom);
  return insertBlockAfterCaret(state, { kind: "atom", runs: [], atom });
}

function insertAtomInCell(state: EditorState, bounds: { start: number; end: number }, atom: NonNullable<TextBlock["atom"]>): EditorState {
  const index = state.selection.focus.block;
  const blocks = state.doc.blocks;
  const cell = blocks[index];
  if (!cell.table) return state;
  if (!blockText(cell) && !cell.atom) {
    const next = blocks.map((block, i) => (i === index ? { ...block, kind: "atom" as const, runs: [], atom } : block));
    return commit(state, { blocks: next }, caret(point(index, 0)));
  }
  const endRow = cell.table.row + cellSpan(cell).rowSpan - 1;
  const grown = insertRowAfter(blocks, bounds, endRow);
  const target = findCell(grown, endRow + 1, cell.table.col);
  if (target < 0) return state;
  const next = grown.map((block, i) => (i === target ? { ...block, kind: "atom" as const, runs: [], atom } : block));
  return commit(state, { blocks: next }, caret(point(target, 0)));
}

// Seleciona o documento inteiro (Cmd/Ctrl+A).
export function selectAll(state: EditorState): EditorState {
  const last = state.doc.blocks.length - 1;
  return setSelection(state, { anchor: point(0, 0), focus: point(last, blockText(state.doc.blocks[last]).length) });
}

// Cmd/Ctrl+Backspace: apaga do início do bloco até o cursor (ou a seleção, se houver).
export function deleteToLineStart(state: EditorState): EditorState {
  if (!isCollapsed(state.selection)) return deleteBackward(state);
  const offset = state.selection.anchor.offset;
  if (offset === 0) return deleteBackward(state);
  return deleteInBlock(state, 0, offset);
}

// Atalhos de Markdown digitados no começo de um parágrafo: "# ", "- ", "1. ", "> ", "- [ ] ".
// Chamado depois de digitar um espaço. Remove o prefixo e aplica o formato do bloco.
export function applyMarkdownShortcut(state: EditorState): EditorState {
  if (!isCollapsed(state.selection)) return state;
  const { block, offset } = state.selection.anchor;
  const current = state.doc.blocks[block];
  if (!current || current.kind !== "paragraph" || current.table || current.atom) return state;
  const before = blockText(current).slice(0, offset);
  // "- " já virou item de lista; "[ ] " logo depois transforma o item em tarefa.
  if (current.list?.type === "bullet" && (before === "[ ] " || before === "[] ")) return patchAt(state, block, offset, { list: { type: "task", checked: false } });
  // Dentro de citação ou callout, listas e títulos também valem; só não cabe citação dentro de citação.
  if (current.list) return state;
  const heading = before.match(/^(#{1,5}) $/);
  if (heading) return patchAt(state, block, offset, { kind: "heading", level: heading[1].length });
  if (before === "- [ ] " || before === "- [] " || before === "[] ") return patchAt(state, block, offset, { list: { type: "task", checked: false } });
  if (before === "- " || before === "* ") return patchAt(state, block, offset, { list: { type: "bullet" } });
  if (/^\d+\. $/.test(before)) return patchAt(state, block, offset, { list: { type: "ordered" } });
  if (before === "> " && !current.quote) return patchAt(state, block, offset, { quote: true });
  return state;
}

// Remove o prefixo digitado e aplica o formato ao bloco, deixando o cursor no início do texto.
function patchAt(state: EditorState, block: number, offset: number, patch: Partial<TextBlock>): EditorState {
  const cleared = deleteInBlock(setSelection(state, { anchor: point(block, 0), focus: point(block, offset) }), 0, offset);
  const next = patchBlocks(setSelection(cleared, caret(point(block, 0))), patch);
  return next;
}

// Tab num item de lista cria subitem; Shift+Tab sobe um nível. Devolve null se o bloco não é item.
export function indentListItem(state: EditorState, outdent: boolean): EditorState | null {
  const index = state.selection.focus.block;
  const current = state.doc.blocks[index];
  if (!current?.list) return null;
  const level = current.indent ?? 0;
  const next = outdent ? Math.max(0, level - 1) : Math.min(4, level + 1);
  if (next === level) return state;
  const blocks = state.doc.blocks.map((block, position) => (position === index ? { ...block, indent: next } : block));
  return commit(state, { blocks }, state.selection);
}

// Cola blocos (vindos de um Markdown copiado) no cursor, mantendo o formato de cada bloco.
// Substitui a seleção, se houver. O texto colado vai até o cursor; o resto da linha segue depois dele.
export function insertBlocks(state: EditorState, pasted: TextBlock[]): EditorState {
  if (pasted.length === 0) return state;
  const cleared = deleteRange(state.doc, state.selection);
  const { block, offset } = cleared.at;
  const doc = cleared.doc;
  const current = doc.blocks[block];
  const head = sliceRuns(current.runs, 0, offset);
  const tail = sliceRuns(current.runs, offset, blockText(current).length);
  const before = doc.blocks.slice(0, block);
  const after = doc.blocks.slice(block + 1);
  if (pasted.length === 1) {
    const only = pasted[0];
    const merged: TextBlock = { ...only, runs: normalizeRuns([...head, ...only.runs, ...tail]) };
    const cursor = head.reduce((sum, run) => sum + run.text.length, 0) + blockText(only).length;
    return commit(state, { blocks: [...before, merged, ...after] }, caret(point(block + (before.length ? 0 : 0), cursor)), false);
  }
  const last = pasted[pasted.length - 1];
  // O começo da linha atual continua como bloco próprio (se tiver conteúdo ou formato);
  // os blocos colados vêm depois, e o último recebe o resto da linha.
  const keepHead = head.some((run) => run.text) || current.kind !== "paragraph" || current.list || current.quote || current.callout || current.column;
  const headBlock: TextBlock = { ...current, runs: normalizeRuns(head) };
  const lastBlock: TextBlock = { ...last, runs: normalizeRuns([...last.runs, ...tail]) };
  const pastedBlocks = [...pasted.slice(0, -1), lastBlock];
  const blocks = [...before, ...(keepHead ? [headBlock] : []), ...pastedBlocks, ...after];
  const lastIndex = before.length + (keepHead ? 1 : 0) + pasted.length - 1;
  return commit(state, { blocks }, caret(point(lastIndex, blockText(last).length)), false);
}

// Troca a marca de um tipo (link ou cor) na seleção: remove a anterior do mesmo tipo e aplica a nova.
// Com `mark` nulo, só remove. Não mexe nas outras marcas do trecho.
export function setMarkOfType(state: EditorState, type: Mark["type"], mark: Mark | null): EditorState {
  if (isCollapsed(state.selection)) return state;
  const { start, end } = orderedRange(state.selection);
  const blocks = state.doc.blocks.map((block, index) => {
    if (index < start.block || index > end.block) return block;
    const from = index === start.block ? start.offset : 0;
    const to = index === end.block ? end.offset : blockText(block).length;
    const length = blockText(block).length;
    const before = sliceRuns(block.runs, 0, from);
    const middle = sliceRuns(block.runs, from, to).map((run) => ({
      text: run.text,
      marks: [...run.marks.filter((item) => item.type !== type), ...(mark ? [mark] : [])],
    }));
    const after = sliceRuns(block.runs, to, length);
    return { ...block, runs: normalizeRuns([...before, ...middle, ...after]) };
  });
  return commit(state, { blocks }, state.selection);
}
