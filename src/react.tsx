import "./rich.css";
import { ActionPanel, ReminderBanner } from "./actions";
import { replaceCapturedRange, selectedPlainText, type AiSelection } from "./aiEdit";
import { DEFAULT_REMINDER_PREFS, type ReminderPrefs } from "./reminders";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { RichEditor } from "./editor";
import { readVariables, splitFrontMatter } from "./variables";
import { foldText } from "./text";
import { blockText, isCollapsed, orderedRange, type Doc, type EditorState, type Mark, type TextBlock } from "./model";
import { htmlOfDoc, positionToDom } from "./dom";
import { rotationFrame } from "./geometry";
import { detectEmbed, type EmbedChoice } from "./embed";
import { cellGeometry, cellsInRect, closedRect, mergeCells, tableBounds, tableSize, type GridRect } from "./table";
import { setMarkOfType, blockMarkdown, blockUnit, deleteInBlock, duplicateBlock, findInDoc, insertAtomAfterCaret, insertParagraphBelow, mergeCellWith, mergeRectAt, moveBlock, setTableLineSize, setAtomAttrs, insertBlockAfterCaret, insertTable, insertText, moveToCell, patchBlocks, removeBlock, replaceMatch, setSelection, slashQuery, splitCellAtCursor, tableInsert, tableRemove, toggleMark } from "./operations";

// Componente React do motor próprio: edição, menu "/" e barra de seleção.

type Translate = (portuguese: string, english: string) => string;
const localDateTime = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

type SlashItem = { label: string; icon: string; group: "basic" | "common"; run: (editor: RichEditor, query: { from: number; to: number }) => void };

const SLASH_ITEMS: SlashItem[] = [
  // Básico: a faixa de ícones do menu "Adicionar abaixo" (texto, títulos, listas, citação, callout, divisor).
  { label: "Texto", icon: "T", group: "basic", run: (e, q) => apply(e, q, { kind: "paragraph", level: undefined }) },
  { label: "Título 1", icon: "H1", group: "basic", run: (e, q) => apply(e, q, { kind: "heading", level: 1 }) },
  { label: "Título 2", icon: "H2", group: "basic", run: (e, q) => apply(e, q, { kind: "heading", level: 2 }) },
  { label: "Título 3", icon: "H3", group: "basic", run: (e, q) => apply(e, q, { kind: "heading", level: 3 }) },
  { label: "Título 4", icon: "H4", group: "basic", run: (e, q) => apply(e, q, { kind: "heading", level: 4 }) },
  { label: "Título 5", icon: "H5", group: "basic", run: (e, q) => apply(e, q, { kind: "heading", level: 5 }) },
  { label: "Lista numerada", icon: "1.", group: "basic", run: (e, q) => apply(e, q, { list: { type: "ordered" } }) },
  { label: "Lista com marcadores", icon: "•", group: "basic", run: (e, q) => apply(e, q, { list: { type: "bullet" } }) },
  { label: "Lista de tarefas", icon: "☑", group: "basic", run: (e, q) => apply(e, q, { list: { type: "task", checked: false } }) },
  { label: "Citação", icon: "❝", group: "basic", run: (e, q) => apply(e, q, { quote: true }) },
  { label: "Callout", icon: "▭", group: "basic", run: (e, q) => apply(e, q, { callout: { emoji: "💡" } }) },
  { label: "Divisor", icon: "―", group: "basic", run: (e, q) => {
      e.dispatch(deleteInBlock(e.state, q.from, q.to));
      e.dispatch(insertBlockAfterCaret(e.state, { kind: "divider", runs: [] }, 0));
    } },
  // Comum: as linhas com ícone do menu "Adicionar abaixo" (tarefa, imagem, vídeo, tabela, botão...).
  { label: "Imagem com legenda", icon: "image", group: "common", run: (e, q) => { e.dispatch(deleteInBlock(e.state, q.from, q.to)); e.dom?.dispatchEvent(new CustomEvent("rich-editor:image")); } },
  // Abre um campo para colar o endereço (vídeo, áudio ou site); o bloco entra ao confirmar.
  { label: "Vídeo ou arquivo", icon: "video", group: "common", run: (e, q) => { e.dispatch(deleteInBlock(e.state, q.from, q.to)); e.dom?.dispatchEvent(new CustomEvent("rich-editor:embed")); } },
  { label: "Tabela", icon: "table", group: "common", run: (e, q) => {
      e.dispatch(deleteInBlock(e.state, q.from, q.to));
      e.dispatch(insertTable(e.state, 2, 2));
    } },
  { label: "Botão", icon: "button", group: "common", run: (e, q) => insertAtom(e, q, { type: "button", attrs: { label: "Botão", href: "https://" } }) },
  { label: "Link para arquivo", icon: "📄", group: "common", run: (e, q) => insertAtom(e, q, { type: "docLink", attrs: { label: "Abrir documento", path: "" } }) },
  { label: "Lembrete", icon: "reminder", group: "common", run: (e, q) => insertAtom(e, q, { type: "reminder", attrs: { at: localDateTime(new Date(Date.now() + 3600000)), message: "Lembrete", emoji: "⏰" } }) },
  { label: "Equação", icon: "∑", group: "common", run: (e, q) => insertAtom(e, q, { type: "math", attrs: { latex: "x^2" } }) },
  { label: "Link embutido", icon: "link", group: "common", run: (e, q) => { e.dispatch(deleteInBlock(e.state, q.from, q.to)); e.dom?.dispatchEvent(new CustomEvent("rich-editor:embed")); } },
  { label: "Emoji", icon: "😀", group: "common", run: (e, q) => { e.dispatch(deleteInBlock(e.state, q.from, q.to)); e.dom?.dispatchEvent(new CustomEvent("rich-editor:emoji")); } },
];

// Bandeiras ISO 3166-1 alpha-2 mais as sequências regionais RGI especiais do Unicode.
// Evita pares arbitrários de letras regionais que não correspondem a bandeiras e viram tofu.
const FLAG_REGION_CODES = `AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW AC CP DG EA EU IC TA UN XK`;

// Conjunto Unicode suportado pelo runtime, mais bandeiras válidas e tons de pele compostos.
const EMOJI_CHOICES = (() => {
  const emoji = /^\p{Emoji}$/u;
  const presentation = /^\p{Emoji_Presentation}$/u;
  const modifierBase = /^\p{Emoji_Modifier_Base}$/u;
  const modifier = /^\p{Emoji_Modifier}$/u;
  const result = new Set<string>();
  for (let cp = 0; cp <= 0x1faff; cp++) {
    const char = String.fromCodePoint(cp);
    if (emoji.test(char) && !modifier.test(char)) result.add(presentation.test(char) ? char : `${char}\uFE0F`);
    if (modifierBase.test(char)) for (let tone = 0x1f3fb; tone <= 0x1f3ff; tone++) result.add(char + String.fromCodePoint(tone));
  }
  for (const code of FLAG_REGION_CODES.split(" ")) {
    result.add(String.fromCodePoint(...Array.from(code, (letter) => 0x1f1e6 + letter.charCodeAt(0) - 65)));
  }
  for (const key of ["#", "*", ...Array.from({ length: 10 }, (_, i) => String(i))]) result.add(`${key}\uFE0F\u20E3`);
  return [...result];
})();

function emojiCategory(emoji: string): string {
  const cp = emoji.codePointAt(0) ?? 0;
  if (cp >= 0x1f1e6 && cp <= 0x1f1ff) return "Bandeiras";
  if (cp >= 0x1f600 && cp <= 0x1f64f) return "Carinhas";
  if ((cp >= 0x1f466 && cp <= 0x1f9dd) || (cp >= 0x1f3fb && cp <= 0x1f3ff)) return "Pessoas";
  if (cp >= 0x1f400 && cp <= 0x1f43f) return "Animais e natureza";
  if (cp >= 0x1f330 && cp <= 0x1f37f) return "Comida e bebida";
  if (cp >= 0x1f680 && cp <= 0x1f6ff) return "Viagem e lugares";
  if (cp >= 0x1f300 && cp <= 0x1f5ff) return "Objetos e símbolos";
  if (cp >= 0x1f900) return "Símbolos e outros";
  return "Símbolos";
}

function groupEmojis(emojis: string[]): Array<[string, string[]]> {
  const groups = new Map<string, string[]>();
  for (const emoji of emojis) {
    const category = emojiCategory(emoji);
    const group = groups.get(category) ?? [];
    group.push(emoji);
    groups.set(category, group);
  }
  return [...groups.entries()];
}

// Insere um bloco atômico depois do bloco do cursor, depois de remover o "/termo".
function insertAtom(editor: RichEditor, query: { from: number; to: number }, atom: NonNullable<import("./model").TextBlock["atom"]>) {
  editor.dispatch(deleteInBlock(editor.state, query.from, query.to));
  editor.dispatch(insertAtomAfterCaret(editor.state, atom));
}

// Texto sem acentos e em minúsculas, para a busca do menu "/" ('tit' encontra 'Título').


// Retângulos da seleção, desenhados pelo editor. O destaque nativo do navegador, entre células de
// tabela, pinta células inteiras (e linhas que não estão selecionadas); por isso ele fica invisível.
type SelRect = { top: number; left: number; width: number; height: number };

// Seleção de células por arrasto: retângulo da grade escolhido com o mouse, e os quadros das células dele.
type CellRange = { start: number; rect: GridRect };

function cellRangeBoxes(host: HTMLElement, blocks: Doc["blocks"], range: CellRange): SelRect[] {
  const bounds = tableBounds(blocks, range.start);
  if (!bounds) return [];
  const out: SelRect[] = [];
  for (const cell of cellGeometry(blocks, bounds)) {
    if (cell.row < range.rect.r0 || cell.row > range.rect.r1 || cell.col < range.rect.c0 || cell.col > range.rect.c1) continue;
    const el = host.querySelector<HTMLElement>(`table[data-table] [data-block="${cell.index}"]`);
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    out.push({ top: rect.top, left: rect.left, width: rect.width, height: rect.height });
  }
  return out;
}

function selectionRects(host: HTMLElement, state: EditorState): SelRect[] {
  if (isCollapsed(state.selection)) return [];
  const { start, end } = orderedRange(state.selection);
  const out: SelRect[] = [];
  for (let index = start.block; index <= end.block; index += 1) {
    const block = state.doc.blocks[index];
    if (!block || block.atom || block.kind === "divider") continue;
    const length = blockText(block).length;
    const from = index === start.block ? start.offset : 0;
    const to = index === end.block ? end.offset : length;
    if (to <= from) continue;
    const a = positionToDom(host, { block: index, offset: from });
    const b = positionToDom(host, { block: index, offset: to });
    if (!a || !b) continue;
    const range = document.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    for (const rect of Array.from(range.getClientRects())) {
      if (rect.width > 0) out.push({ top: rect.top, left: rect.left, width: rect.width, height: rect.height });
    }
  }
  return out;
}

type TableUi = {
  cols: Array<{ index: number; left: number; top: number; width: number; right: number; cell: number }>;
  rows: Array<{ index: number; left: number; top: number; height: number; bottom: number; cell: number }>;
  box: { top: number; left: number; width: number; height: number };
};

// Posições das alças da tabela onde o cursor está (null se o cursor não está numa tabela).
function tableUi(host: HTMLElement, state: EditorState): TableUi | null {
  const bounds = tableBounds(state.doc.blocks, state.selection.focus.block);
  if (!bounds) return null;
  const trs = Array.from(host.querySelectorAll<HTMLTableRowElement>("table[data-table] tr"));
  // Uma alça por coluna da grade. Cada coluna usa a célula de cima que a cobre; numa mesclagem,
  // a largura da célula é dividida pelas colunas que ela ocupa.
  const cells = cellGeometry(state.doc.blocks, bounds);
  const count = tableSize(state.doc.blocks, bounds).cols;
  const cols: TableUi["cols"] = [];
  for (let col = 0; col < count; col += 1) {
    const covering = cells.filter((cell) => col >= cell.col && col < cell.col + cell.colSpan).sort((a, b) => a.row - b.row)[0];
    const el = covering && host.querySelector<HTMLElement>(`table[data-table] [data-block="${covering.index}"]`);
    if (!covering || !el) continue;
    const rect = el.getBoundingClientRect();
    const width = rect.width / covering.colSpan;
    const left = rect.left + (col - covering.col) * width;
    cols.push({ index: col, left, top: rect.top - 12, width, right: left + width, cell: covering.index });
  }
  const rows = trs.map((tr, index) => {
    const rect = tr.getBoundingClientRect();
    // A célula que começa nesta linha dá a altura (a primeira que a linha tem, se houver).
    const cell = cells.find((c) => c.row === index && c.index >= bounds.start && c.index < bounds.end)?.index ?? -1;
    return { index, left: rect.left - 12, top: rect.top, height: rect.height, bottom: rect.bottom, cell };
  });
  const table = host.querySelector<HTMLElement>(`table[data-table]`)?.getBoundingClientRect();
  const box = table ? { top: table.top, left: table.left, width: table.width, height: table.height } : { top: 0, left: 0, width: 0, height: 0 };
  return { cols, rows, box };
}

// Endereço do link da seleção, se houver (para o campo já vir preenchido ao editar).
function linkAtSelection(state: EditorState): string {
  const { block, offset } = state.selection.anchor;
  const runs = state.doc.blocks[block]?.runs ?? [];
  let cursor = 0;
  for (const run of runs) {
    const end = cursor + run.text.length;
    const link = run.marks.find((mark) => mark.type === "link");
    if (link && link.type === "link" && offset >= cursor && offset <= end) return link.href;
    cursor = end;
  }
  return "https://";
}

// Ícones de traço do menu da alça (estilo de linha, como os menus do sistema).
const MENU_ICON_PATHS: Record<string, string[]> = {
  type: ["M4 7V4h16v3", "M9 20h6", "M12 4v16"],
  copy: ["M9 9h11v11H9z", "M5 15V5a1 1 0 0 1 1-1h10"],
  scissors: ["M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M8.5 7.5L20 19", "M8.5 16.5L20 5"],
  duplicate: ["M9 9h11v11H9z", "M5 15V5a1 1 0 0 1 1-1h10", "M14.5 12v5M12 14.5h5"],
  plus: ["M4 4h16v16H4z", "M12 8v8M8 12h8"],
  trash: ["M4 7h16", "M10 11v6M14 11v6", "M6 7l1 13h10l1-13", "M9 7V4h6v3"],
  bold: ["M6 4h8a4 4 0 0 1 0 8H6z", "M6 12h9a4 4 0 0 1 0 8H6z"],
  italic: ["M19 4h-9", "M14 20H5", "M15 4L9 20"],
  strike: ["M16 6.5A4 4 0 0 0 12 4H9.5a3.5 3.5 0 0 0 0 7H14", "M4 12h16", "M12 13.5a3.5 3.5 0 0 1 0 7H8"],
  underline: ["M6 4v7a6 6 0 0 0 12 0V4", "M4 20h16"],
  code: ["M8 8l-4 4 4 4", "M16 8l4 4-4 4", "M14 5l-4 14"],
  highlight: ["M9 11l-5 5v3h3l5-5", "M14 4l6 6-8 8-6-6z"],
  link: ["M10 13a5 5 0 0 0 7.07 0l2.83-2.83a5 5 0 0 0-7.07-7.07L11 5", "M14 11a5 5 0 0 0-7.07 0L4.1 13.83a5 5 0 0 0 7.07 7.07L13 19"],
  color: ["M12 3a9 9 0 1 0 0 18c1 0 1.5-.7 1.5-1.5 0-.9-.6-1.4-.6-2.3 0-.8.6-1.2 1.4-1.2H17a4 4 0 0 0 4-4C21 6.7 17 3 12 3z"],
  close: ["M6 6l12 12", "M18 6L6 18"],
  align: ["M4 6h16", "M4 10h10", "M4 14h16", "M4 18h10"],
  indent: ["M4 6h16", "M10 12h10", "M4 18h16", "M4 9l3 3-3 3"],
  task: ["M4 4h16v16H4z", "M8 12l3 3 5-6"],
  table: ["M3 4h18v16H3z", "M3 10h18", "M3 15h18", "M9 4v16", "M15 4v16"],
  columns: ["M3 4h18v16H3z", "M9 4v16", "M15 4v16"],
  callout: ["M4 5h16v14H4z", "M4 10h16"],
  image: ["M4 4h16v16H4z", "M4 16l5-5 4 4 3-3 4 4", "M9 9a1.5 1.5 0 1 0 0-.01"],
  video: ["M4 6h11v12H4z", "M15 10l5-3v10l-5-3"],
  button: ["M4 6h16v12H4z", "M9 12h6"],
  reminder: ["M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z", "M12 8v4l3 2"],
  sparkle: ["M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"],
  mergeRight: ["M3 5h8v14H3z", "M13 12h8", "M18 9l3 3-3 3"],
  mergeDown: ["M5 3h14v8H5z", "M12 13v8", "M9 18l3 3 3-3"],
  split: ["M4 4h16v16H4z", "M12 4v16", "M4 12h16"],
  math: ["M6 5h12l-6 7 6 7H6"],
  width: ["M3 12h18", "M3 8v8", "M21 8v8"],
  rotate: ["M20 12a8 8 0 1 1-2.34-5.66", "M20 4v4h-4"],
  crop: ["M6 2v16h16", "M2 6h16v16"],
  card: ["M4 5h16v14H4z", "M7 9h10M7 13h6"],
  caption: ["M4 4h16v12H4z", "M7 20h10"],
  reset: ["M3 12a9 9 0 1 0 3-6.7", "M3 4v5h5"],
};

// Ícone do menu "/": um nome do desenho (MenuIcon) ou um símbolo de texto.
function SlashIcon({ icon }: { icon: string }) {
  return MENU_ICON_PATHS[icon] ? <MenuIcon name={icon} /> : <span className="rich-slash-glyph" aria-hidden="true">{icon}</span>;
}

function MenuIcon({ name }: { name: string }) {
  return (
    <svg className="rich-menu-icon" viewBox="0 0 24 24" aria-hidden="true">
      {(MENU_ICON_PATHS[name] ?? []).map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

// Referencial de uma imagem girada: converte entre a tela e a imagem sem girar (no centro dela).
function figureFrame(img: HTMLElement, rotation: number) {
  const rect = img.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  return { w: img.offsetWidth || rect.width, h: img.offsetHeight || rect.height, ...rotationFrame(cx, cy, rotation) };
}

// Menu da alça: abre para baixo; perto do fim da tela, abre para cima; e nunca sai da janela.
function blockMenuPlacement(menu: { top: number; left: number }): CSSProperties {
  const left = Math.min(Math.max(8, menu.left), window.innerWidth - 230);
  if (menu.top > window.innerHeight * 0.5) return { position: "fixed", bottom: window.innerHeight - menu.top + 34, left, maxHeight: menu.top - 16 };
  return { position: "fixed", top: menu.top, left, maxHeight: window.innerHeight - menu.top - 16 };
}

// Posição logo abaixo do caret (para posicionar menus flutuantes).
// Posição do menu "/": abaixo do cursor; acima dele quando não cabe embaixo na janela (senão ele sai da tela).
const SLASH_MENU_MAX_HEIGHT = 420;
function caretBelow(): { top?: number; bottom?: number; left: number } {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return { top: 0, left: 0 };
  const rect = selection.getRangeAt(0).getBoundingClientRect();
  if (rect.bottom + 6 + SLASH_MENU_MAX_HEIGHT <= window.innerHeight) return { top: rect.bottom + 6, left: rect.left };
  return { bottom: window.innerHeight - rect.top + 6, left: rect.left };
}

// Linha de destino de um bloco arrastado: gap de inserção e posição (no conteúdo rolável do editor).
type DropTarget = { gap: number; line: number; left: number; width: number };

// Alça à esquerda do bloco com o cursor (ou da tabela, se o cursor está numa célula). Posição no conteúdo rolável.
function gripFor(host: HTMLElement, state: EditorState, block = state.selection.focus.block): { top: number; left: number; block: number } | null {
  const el = host.querySelector<HTMLElement>(`[data-block="${block}"]`);
  const wrap = host.parentElement;
  if (!el || !wrap) return null;
  const rect = (el.closest("table") ?? el).getBoundingClientRect();
  const wrapRect = wrap.getBoundingClientRect();
  return { top: rect.top - wrapRect.top + wrap.scrollTop + rect.height / 2 - 12, left: rect.left - wrapRect.left - 28, block };
}

// Onde soltar um bloco arrastado: a linha entre dois blocos de topo (uma tabela conta como um só).
// Null quando soltar dentro da própria unidade (nada muda).
function dropTarget(host: HTMLElement, blocks: TextBlock[], block: number, clientY: number): DropTarget | null {
  const wrap = host.parentElement;
  if (!wrap) return null;
  const items = Array.from(host.children).flatMap((child) => {
    const el = child as HTMLElement;
    const indexes = el.hasAttribute("data-block")
      ? [Number(el.getAttribute("data-block"))]
      : Array.from(el.querySelectorAll<HTMLElement>("[data-block]")).map((cell) => Number(cell.getAttribute("data-block")));
    if (indexes.length === 0) return [];
    return [{ start: Math.min(...indexes), end: Math.max(...indexes) + 1, rect: el.getBoundingClientRect() }];
  });
  if (items.length === 0) return null;
  const slot = items.find((item) => clientY < item.rect.top + item.rect.height / 2);
  const last = items[items.length - 1];
  const gap = slot ? slot.start : last.end;
  const y = slot ? slot.rect.top : last.rect.bottom;
  const unit = blockUnit(blocks, block);
  if (gap >= unit.start && gap <= unit.end) return null;
  const wrapRect = wrap.getBoundingClientRect();
  const hostRect = host.getBoundingClientRect();
  return { gap, line: y - wrapRect.top + wrap.scrollTop, left: hostRect.left - wrapRect.left, width: hostRect.width };
}

// Copia texto para a área de transferência; a promessa falha se o sistema não permitir.
// Copia com formato: HTML para outros programas e Markdown para o próprio editor.
function copyRich(markdown: string, html: string): Promise<void> {
  return Promise.resolve().then(() => {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      return navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([markdown], { type: "text/plain" }),
          "text/html": new Blob([html], { type: "text/html" }),
        }),
      ]);
    }
    return navigator.clipboard.writeText(markdown);
  });
}

// HTML do bloco (ou da tabela, ou do grupo inteiro de contêiner) sob a alça.
function blockHtml(doc: Doc, index: number): string {
  const unit = blockUnit(doc.blocks, index);
  return htmlOfDoc({ blocks: doc.blocks.slice(unit.start, unit.end) });
}

// Remove o "/termo" e aplica o formato no bloco.
function apply(editor: RichEditor, query: { from: number; to: number }, patch: Parameters<typeof patchBlocks>[1]) {
  const cleared = deleteInBlock(editor.state, query.from, query.to);
  editor.dispatch(patchBlocks(cleared, patch));
}

const MARKS: Array<{ label: string; icon: string; mark: Mark }> = [
  { label: "Negrito", icon: "bold", mark: { type: "bold" } },
  { label: "Itálico", icon: "italic", mark: { type: "italic" } },
  { label: "Tachado", icon: "strike", mark: { type: "strike" } },
  { label: "Sublinhado", icon: "underline", mark: { type: "underline" } },
  { label: "Código", icon: "code", mark: { type: "code" } },
  { label: "Destaque", icon: "highlight", mark: { type: "highlight" } },
  { label: "Equação inline", icon: "math", mark: { type: "math" } },
];

// Pedido de sugestão de IA: o texto selecionado e a função que aplica a resposta aceita.
// `apply` devolve false se o trecho mudou desde o pedido.
export type AiEditRequest = { text: string; apply: (replacement: string) => boolean };

export function RichEditorView({
  value,
  onChange,
  onAskAi,
  onReady,
  onOpenDocument,
  onOpenUrl,
  images = [],
  listFiles,
  reminderPrefs = DEFAULT_REMINDER_PREFS,
  tableOfContents = true,
  t,
}: {
  value: string;
  images?: Array<{ relativePath: string; dataUrl: string }>;
  listFiles?: () => Promise<string[]>;
  reminderPrefs?: ReminderPrefs;
  // false esconde o índice de títulos (☰) do editor.
  tableOfContents?: boolean;
  onChange?: (markdown: string) => void;
  onReady?: (editor: RichEditor) => void;
  onOpenDocument?: (path: string) => void;
  onOpenUrl?: (url: string) => void;
  onAskAi?: (request: AiEditRequest) => void;
  t: Translate;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const imagesRef = useRef(images);
  imagesRef.current = images;
  const editorRef = useRef<RichEditor | null>(null);
  const lastEmitted = useRef<string | null>(null);
  // Front matter (cabeçalho `---`) fica fora do editor: o editor vê só o corpo e o texto volta com ele.
  const frontRef = useRef("");
  const [state, setState] = useState<EditorState | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [slash, setSlash] = useState<{ from: number; to: number; query: string; top?: number; bottom?: number; left: number } | null>(null);
  const [slashActive, setSlashActive] = useState(0);
  useEffect(() => {
    setSlashActive(0);
  }, [slash?.query]);
  // Setas escolhem, Enter aplica, Escape fecha o menu "/".
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onKey = (event: KeyboardEvent) => {
      const editor = editorRef.current;
      if (!slash || !editor) return;
      const items = SLASH_ITEMS.filter((item) => !slash.query || foldText(item.label).includes(foldText(slash.query)));
      if (items.length === 0) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setSlashActive((current) => (current + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
      } else if (event.key === "Enter") {
        event.preventDefault();
        items[Math.min(slashActive, items.length - 1)].run(editor, slash);
        setSlash(null);
      } else if (event.key === "Escape") {
        event.preventDefault();
        setSlash(null);
      }
    };
    host.addEventListener("keydown", onKey, true);
    return () => host.removeEventListener("keydown", onKey, true);
  }, [slash, slashActive]);
  const [selectionBox, setSelectionBox] = useState<{ top: number; left: number } | null>(null);
  const [selRects, setSelRects] = useState<SelRect[]>([]);
  const [emojiAt, setEmojiAt] = useState<{ top: number; left: number; anchorTop: number; anchorBottom: number } | null>(null);
  const emojiPickerRef = useRef<HTMLDivElement>(null);
  const [emojiSearch, setEmojiSearch] = useState("");
  const [imagePickAt, setImagePickAt] = useState<{ top: number; left: number } | null>(null);
  const [embedInput, setEmbedInput] = useState<{ top: number; left: number } | null>(null);
  const [embedDraft, setEmbedDraft] = useState("");
  const [embedEdit, setEmbedEdit] = useState<{ block: number; top: number; left: number } | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [blockMenu, setBlockMenu] = useState<{ top: number; left: number; block: number } | null>(null);
  const [menuTip, setMenuTip] = useState<{ text: string; top: number; left: number } | null>(null);
  const [gridHover, setGridHover] = useState<{ r: number; c: number } | null>(null);
  const [table, setTable] = useState<TableUi | null>(null);
  const [figure, setFigure] = useState<{ block: number } | null>(null);
  const [cropMode, setCropMode] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [action, setAction] = useState<{ block: number; top: number; left: number } | null>(null);
  const [linkDraft, setLinkDraft] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (!emojiAt) return;
    const placePicker = () => {
      const picker = emojiPickerRef.current;
      if (!picker) return;
      const rect = picker.getBoundingClientRect();
      const margin = 8;
      const maxLeft = Math.max(margin, window.innerWidth - rect.width - margin);
      const left = Math.min(Math.max(margin, emojiAt.left), maxLeft);
      const maxTop = Math.max(margin, window.innerHeight - rect.height - margin);
      const below = emojiAt.anchorBottom + 6;
      const above = emojiAt.anchorTop - rect.height - 6;
      const top = below + rect.height <= window.innerHeight - margin
        ? below
        : above >= margin
          ? above
          : Math.min(Math.max(margin, below), maxTop);
      if (left !== emojiAt.left || top !== emojiAt.top) setEmojiAt({ ...emojiAt, top, left });
    };
    placePicker();
    window.addEventListener("resize", placePicker);
    return () => window.removeEventListener("resize", placePicker);
  }, [emojiAt]);
  const [colorOpen, setColorOpen] = useState(false);
  const [tableMenu, setTableMenu] = useState<{ kind: "row" | "column"; index: number; top: number; left: number } | null>(null);
  // Menu da alça da tabela fecha ao clicar fora dele e das alças (que abrem o próprio menu).
  useEffect(() => {
    if (!tableMenu) return;
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(".rich-block-menu, .rich-table-handle")) return;
      setTableMenu(null);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [tableMenu]);
  const [grip, setGrip] = useState<{ top: number; left: number; block: number } | null>(null);
  // Alça do bloco sob o mouse (aparece só de passar o cursor); sem mouse, vale a do bloco com o cursor.
  // O mouse atravessa a faixa entre o texto e a alça: por isso o controle fica no contêiner todo, não só no bloco.
  const [hoverGrip, setHoverGrip] = useState<{ top: number; left: number; block: number } | null>(null);
  const shownGrip = hoverGrip ?? grip;
  useEffect(() => {
    const host = hostRef.current;
    const wrap = host?.parentElement;
    if (!host || !wrap) return;
    const onMove = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      // Sobre a alça ou na faixa vazia ao lado: mantém a alça que está aberta.
      if (!target || target.closest(".rich-block-grip")) return;
      const el = target.closest<HTMLElement>("[data-block]");
      const editor = editorRef.current;
      if (!el || !editor || !host.contains(el)) return;
      setHoverGrip(gripFor(host, editor.state, Number(el.getAttribute("data-block"))));
    };
    const onLeave = (event: PointerEvent) => {
      if (event.relatedTarget instanceof Element && wrap.contains(event.relatedTarget)) return;
      setHoverGrip(null);
    };
    wrap.addEventListener("pointermove", onMove);
    wrap.addEventListener("pointerleave", onLeave);
    return () => {
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerleave", onLeave);
    };
  }, []);
  const [drag, setDrag] = useState<DropTarget | null>(null);
  const [cellRange, setCellRange] = useState<CellRange | null>(null);
  // A barra "Separar células" só aparece ao clicar numa célula mesclada, e some com a próxima ação.
  const [splitOpen, setSplitOpen] = useState(false);
  const lastDoc = useRef<Doc | null>(null);
  // Fecha a barra de separar quando o documento muda ou quando se clica fora da tabela e da barra.
  useEffect(() => {
    if (!splitOpen) return;
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(".rich-cell-bar, [data-table]")) return;
      setSplitOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [splitOpen]);
  // Fim do último arrasto: o clique que o navegador dispara logo depois não abre o menu.
  const justDragged = useRef(0);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const { front, body } = splitFrontMatter(value);
    frontRef.current = front;
    let editor: RichEditor | null = null;
    try {
      editor = new RichEditor(body);
      editor.setVariables(readVariables(value));
      editorRef.current = editor;
      editor.mount(host);
      lastEmitted.current = front + editor.markdown();
      onReady?.(editor);
    } catch (error) {
      editor?.destroy();
      editorRef.current = null;
      const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      console.error("Falha ao montar o editor visual", error);
      setRuntimeError(message);
      return;
    }
    const mountedEditor = editor;
    // Cliques nos blocos de ação: botão abre o endereço; link para arquivo abre o documento.
    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-atom]") : null;
      // Clique simples usa o componente (abre o link ou o documento); Cmd/Ctrl+clique abre as propriedades.
      // O bloco clicado vira a seleção do modelo: sem isso a alça e o menu (copiar, arrastar) não aparecem.
      const selectable = (event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-atom], figure[data-block]") : null) ?? null;
      if (selectable) {
        const block = Number(selectable.getAttribute("data-block"));
        if (!Number.isNaN(block)) {
          const position = { block, offset: 0 };
          editor.dispatch(setSelection(editor.state, { anchor: position, focus: position }));
        }
      }
      if (!target) setAction(null);
      if (target && (event.metaKey || event.ctrlKey)) {
        const rect = target.getBoundingClientRect();
        setAction({ block: Number(target.getAttribute("data-block")), top: rect.bottom + 6, left: rect.left });
        setFigure(null);
        return;
      }
      const picture = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("figure[data-block]") : null;
      setFigure(picture ? { block: Number(picture.getAttribute("data-block")) } : null);
      if (!target) return;
      const index = Number(target.getAttribute("data-block"));
      const atom = editor.state.doc.blocks[index]?.atom;
      if (!atom) return;
      if (atom.type === "reminder" || atom.type === "math") {
        const rect = target.getBoundingClientRect();
        setAction({ block: index, top: rect.bottom + 6, left: rect.left });
        return;
      }
      if (atom.type === "embed") {
        // Cartão de site abre o endereço; vídeo e áudio usam os próprios controles. Clicar mostra o tipo.
        const view = detectEmbed(String(atom.attrs.url ?? ""), (atom.attrs.kind as EmbedChoice) || "auto");
        if (view?.mode === "link") onOpenUrl?.(view.href);
        const rect = target.getBoundingClientRect();
        setEmbedEdit({ block: index, top: rect.bottom + 6, left: rect.left });
      }
      if (atom.type === "button" && typeof atom.attrs.href === "string" && atom.attrs.href) onOpenUrl?.(atom.attrs.href);
      if (atom.type === "docLink" && typeof atom.attrs.path === "string" && atom.attrs.path) onOpenDocument?.(atom.attrs.path);
    };
    host.addEventListener("click", onClick);
    const unsubscribe = mountedEditor.subscribe((next) => {
      if (lastDoc.current && lastDoc.current !== next.doc) setSplitOpen(false);
      lastDoc.current = next.doc;
      setState(next);
      const markdown = frontRef.current + editor.markdown();
      lastEmitted.current = markdown;
      onChange?.(markdown);
      const query = slashQuery(next);
      setSlash(query ? { ...query, ...caretBelow() } : null);
      updateSelectionBox();
      const host = hostRef.current;
      setTable(host ? tableUi(host, next) : null);
      setSelRects(host ? selectionRects(host, next) : []);
      requestAnimationFrame(() => setGrip(host?.isConnected ? gripFor(host, next) : null));
    });
    setState(mountedEditor.state);
    setGrip(gripFor(host, mountedEditor.state));
    return () => {
      unsubscribe();
      host.removeEventListener("click", onClick);
      mountedEditor.destroy();
      editorRef.current = null;
    };
    // O editor é criado uma vez por montagem; mudanças externas passam por `value` abaixo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Imagens da pasta do documento: a figura mostra o dataUrl do arquivo com o mesmo caminho relativo.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.setImageResolver((source) => imagesRef.current.find((image) => image.relativePath === source)?.dataUrl ?? source);
  }, [images]);

  // Conteúdo vindo de fora (outro arquivo): recarrega só quando é diferente do que o editor já tem.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || value === lastEmitted.current) return;
    const { front, body } = splitFrontMatter(value);
    frontRef.current = front;
    // Mudar só as variáveis (front matter) não recarrega o texto: o editor só redesenha os valores.
    editor.setVariables(readVariables(value));
    if (body !== editor.markdown()) editor.load(body);
    lastEmitted.current = front + editor.markdown();
  }, [value]);

  // Enquanto o campo do link ou a paleta de cores estão abertos, a barra não se fecha:
  // o foco no campo muda a seleção do navegador, o que antes apagava a barra.
  const toolbarBusy = useRef(false);
  const lastToolbarBox = useRef<{ top: number; left: number } | null>(null);
  if (selectionBox) lastToolbarBox.current = selectionBox;
  toolbarBusy.current = linkDraft !== null || colorOpen;
  function updateSelectionBox() {
    if (toolbarBusy.current) return;
    const selection = window.getSelection();
    const host = hostRef.current;
    if (!selection || selection.rangeCount === 0 || !host) return setSelectionBox(null);
    const range = selection.getRangeAt(0);
    if (range.collapsed || !host.contains(range.commonAncestorContainer)) return setSelectionBox(null);
    const rect = range.getBoundingClientRect();
    // Acima do trecho; se não couber no topo da tela, abaixo dele.
    const top = rect.top >= 60 ? rect.top - 44 : rect.bottom + 8;
    setSelectionBox({ top, left: Math.max(8, rect.left) });
  }

  const editor = editorRef.current;
  const current = state ?? editor?.state ?? null;
  const matches = editor && current && findOpen ? findInDoc(current, findText) : [];
  const outline = current && tableOfContents
    ? current.doc.blocks.flatMap((block, index) => (block.kind === "heading" ? [{ index, level: block.level ?? 1, text: blockText(block) }] : []))
    : [];
  // Vai para o título: cursor no início dele e rolagem até ele.
  function jumpTo(index: number) {
    if (!editor) return;
    const position = { block: index, offset: 0 };
    editor.dispatch(setSelection(editor.state, { anchor: position, focus: position }));
    hostRef.current?.querySelector(`[data-block="${index}"]`)?.scrollIntoView({ block: "center" });
  }

  // O item "Emoji" do menu / abre o seletor perto do cursor.
  useEffect(() => {
    const eventHost = hostRef.current;
    if (!eventHost) return;
    const onEmoji = () => {
      // Espera o editor redesenhar: logo após o "/termo" ser apagado, a seleção ainda aponta para o DOM antigo.
      requestAnimationFrame(() => {
        const host = hostRef.current;
        const editor = editorRef.current;
        const selection = window.getSelection();
        let rect: DOMRect | null = null;
        if (selection && selection.rangeCount > 0) {
          const range = selection.getRangeAt(0);
          if (host?.contains(range.startContainer)) rect = range.getBoundingClientRect();
        }
        if ((!rect || (rect.width === 0 && rect.height === 0)) && host && editor) {
          const block = host.querySelector<HTMLElement>(`[data-block="${editor.state.selection.focus.block}"]`);
          rect = block?.getBoundingClientRect() ?? null;
        }
        if (!rect) return;
        // Abre abaixo do cursor; perto do fim da tela, abre acima; e nunca sai da janela.
        const left = Math.max(8, rect.left);
        setEmojiAt({ top: rect.bottom + 6, left, anchorTop: rect.top, anchorBottom: rect.bottom });
      });
    };
    eventHost.addEventListener("rich-editor:emoji", onEmoji);
    return () => eventHost.removeEventListener("rich-editor:emoji", onEmoji);
  }, []);

  // O item "Imagem com legenda" do menu / abre a lista de imagens perto do cursor.
  useEffect(() => {
    const eventHost = hostRef.current;
    if (!eventHost) return;
    const onImage = () => {
      requestAnimationFrame(() => {
        const host = hostRef.current;
        const editor = editorRef.current;
        const selection = window.getSelection();
        let rect: DOMRect | null = null;
        if (selection && selection.rangeCount > 0 && host?.contains(selection.getRangeAt(0).startContainer)) rect = selection.getRangeAt(0).getBoundingClientRect();
        if ((!rect || (rect.width === 0 && rect.height === 0)) && host && editor) {
          rect = host.querySelector<HTMLElement>(`[data-block="${editor.state.selection.focus.block}"]`)?.getBoundingClientRect() ?? null;
        }
        if (!rect) return;
        const width = 300;
        const height = 260;
        const below = rect.bottom + 6;
        const top = below + height > window.innerHeight ? Math.max(8, rect.top - height - 6) : below;
        setImagePickAt({ top, left: Math.min(Math.max(8, rect.left), window.innerWidth - width - 8) });
      });
    };
    eventHost.addEventListener("rich-editor:image", onImage);
    return () => eventHost.removeEventListener("rich-editor:image", onImage);
  }, []);

  // O item "Link embutido" do menu / abre o campo do endereço perto do cursor.
  useEffect(() => {
    const eventHost = hostRef.current;
    if (!eventHost) return;
    const onEmbed = () => {
      requestAnimationFrame(() => {
        const host = hostRef.current;
        const editor = editorRef.current;
        const selection = window.getSelection();
        let rect: DOMRect | null = null;
        if (selection && selection.rangeCount > 0 && host?.contains(selection.getRangeAt(0).startContainer)) rect = selection.getRangeAt(0).getBoundingClientRect();
        if ((!rect || (rect.width === 0 && rect.height === 0)) && host && editor) {
          rect = host.querySelector<HTMLElement>(`[data-block="${editor.state.selection.focus.block}"]`)?.getBoundingClientRect() ?? null;
        }
        if (!rect) return;
        const width = 360;
        const below = rect.bottom + 6;
        const top = below + 48 > window.innerHeight ? Math.max(8, rect.top - 54) : below;
        setEmbedDraft("");
        setEmbedInput({ top, left: Math.min(Math.max(8, rect.left), window.innerWidth - width - 8) });
      });
    };
    eventHost.addEventListener("rich-editor:embed", onEmbed);
    return () => eventHost.removeEventListener("rich-editor:embed", onEmbed);
  }, []);

  // Seleção de texto (mouse ou teclado): mostra a barra de formatação flutuante.
  useEffect(() => {
    const onSelection = () => updateSelectionBox();
    document.addEventListener("selectionchange", onSelection);
    return () => document.removeEventListener("selectionchange", onSelection);
  }, []);

  // Rolar a página (ou qualquer área com rolagem) move o texto: as alças e barras fixas são recalculadas.
  // Menus abertos num ponto específico fecham, como nos editores comuns.
  const [, setScrollTick] = useState(0);
  useEffect(() => {
    const onScroll = () => {
      const host = hostRef.current;
      const editor = editorRef.current;
      if (host && editor) {
        setTable(tableUi(host, editor.state));
        setSelRects(selectionRects(host, editor.state));
      }
      updateSelectionBox();
      setBlockMenu(null);
      setAction(null);
      setScrollTick((tick) => tick + 1);
    };
    window.addEventListener("scroll", onScroll, true);
    return () => window.removeEventListener("scroll", onScroll, true);
  }, []);


  // Cursor movido sem digitar (setas, clique): atualiza as alças da tabela.
  useEffect(() => {
    const onSelection = () => {
      const host = hostRef.current;
      const editor = editorRef.current;
      if (host && editor) {
        setTable(tableUi(host, editor.state));
        setSelRects(selectionRects(host, editor.state));
        setGrip(gripFor(host, editor.state));
      }
    };
    document.addEventListener("selectionchange", onSelection);
    return () => document.removeEventListener("selectionchange", onSelection);
  }, []);

  // Arrastar de uma célula até outra da mesma tabela escolhe um retângulo de células para mesclar.
  // O navegador pintaria células inteiras e linhas fora da seleção; por isso a seleção nativa é limpa
  // e o retângulo é desenhado pelo editor.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const cellOf = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>("table[data-table] [data-block]") : null);
    let anchor: number | null = null;
    const onDown = (event: PointerEvent) => {
      anchor = null;
      setCellRange(null);
      setSplitOpen(false);
      if (event.button !== 0) return;
      const cell = cellOf(event.target);
      if (!cell) return;
      anchor = Number(cell.getAttribute("data-block"));
      const block = editorRef.current?.state.doc.blocks[anchor];
      setSplitOpen(!!block?.table && ((block.table.rowspan ?? 1) > 1 || (block.table.colspan ?? 1) > 1));
    };
    const onMove = (event: PointerEvent) => {
      const editor = editorRef.current;
      if (anchor === null || !editor || !(event.buttons & 1)) return;
      const cell = cellOf(event.target);
      if (!cell) return;
      const index = Number(cell.getAttribute("data-block"));
      const blocks = editor.state.doc.blocks;
      const bounds = tableBounds(blocks, anchor);
      if (!bounds || index < bounds.start || index >= bounds.end || index === anchor) return;
      const geometry = cellGeometry(blocks, bounds);
      const a = geometry.find((c) => c.index === anchor)!;
      const b = geometry.find((c) => c.index === index)!;
      const rect = closedRect(blocks, bounds, {
        r0: Math.min(a.row, b.row),
        c0: Math.min(a.col, b.col),
        r1: Math.max(a.row + a.rowSpan - 1, b.row + b.rowSpan - 1),
        c1: Math.max(a.col + a.colSpan - 1, b.col + b.colSpan - 1),
      });
      setCellRange({ start: bounds.start, rect });
      window.getSelection()?.removeAllRanges();
      event.preventDefault();
    };
    const onUp = () => { anchor = null; };
    const onKey = (event: KeyboardEvent) => { if (!event.metaKey && !event.ctrlKey && !event.altKey) { setCellRange(null); setSplitOpen(false); } };
    host.addEventListener("pointerdown", onDown);
    host.addEventListener("pointermove", onMove);
    host.addEventListener("keydown", onKey);
    window.addEventListener("pointerup", onUp);
    return () => {
      host.removeEventListener("pointerdown", onDown);
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);

  // Tab e Shift+Tab percorrem as células da tabela.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onKey = (event: KeyboardEvent) => {
      const editor = editorRef.current;
      if (event.key !== "Tab" || !editor) return;
      const next = moveToCell(editor.state, event.shiftKey);
      if (!next) return;
      event.preventDefault();
      editor.dispatch(next);
    };
    host.addEventListener("keydown", onKey);
    return () => host.removeEventListener("keydown", onKey);
  }, []);

  // Ctrl/Cmd+F abre a barra quando o editor tem o foco.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const host = hostRef.current;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f" && host && host.contains(document.activeElement)) {
        event.preventDefault();
        setFindOpen(true);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // Alça do bloco: um clique abre o menu (abaixo da alça); arrastar move o bloco ou a tabela.
  function openBlockMenu(button: HTMLElement, block: number) {
    const rect = button.getBoundingClientRect();
    setMenuTip(null);
    setGridHover(null);
    setBlockMenu({ top: rect.bottom + 4, left: rect.left, block });
  }
  function startGripDrag(event: React.PointerEvent<HTMLButtonElement>, block: number) {
    if (event.button !== 0) return;
    const startY = event.clientY;
    let dragging = false;
    let target: DropTarget | null = null;
    const move = (moveEvent: PointerEvent) => {
      if (!dragging) {
        // Pequeno limiar: um clique com um tremor de mão ainda abre o menu.
        if (Math.abs(moveEvent.clientY - startY) < 4) return;
        dragging = true;
      }
      const host = hostRef.current;
      const live = editorRef.current;
      target = host && live ? dropTarget(host, live.state.doc.blocks, block, moveEvent.clientY) : null;
      setDrag(target);
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      if (!dragging) return;
      justDragged.current = Date.now();
      setDrag(null);
      const live = editorRef.current;
      if (target && live) live.dispatch(moveBlock(live.state, block, target.gap));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }
  // Arrastar a borda de uma coluna ou linha muda o tamanho dela. Cada movimento vira um passo só no desfazer.
  function startLineResize(event: React.PointerEvent<HTMLDivElement>, axis: "row" | "col", index: number, startSize: number) {
    if (event.button !== 0) return;
    event.preventDefault();
    const startPos = axis === "col" ? event.clientX : event.clientY;
    const min = axis === "col" ? 40 : 20;
    let moved = false;
    const move = (moveEvent: PointerEvent) => {
      const live = editorRef.current;
      if (!live) return;
      const pos = axis === "col" ? moveEvent.clientX : moveEvent.clientY;
      const px = Math.max(min, Math.round(startSize + pos - startPos));
      live.dispatch(setTableLineSize(live.state, axis, index, px, !moved));
      moved = true;
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  // O menu da alça fecha ao clicar fora dele (a própria alça fica de fora, pois abre o menu).
  useEffect(() => {
    if (!blockMenu) return;
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(".rich-block-menu, .rich-block-grip")) return;
      setBlockMenu(null);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [blockMenu]);
  const filtered = slash ? SLASH_ITEMS.filter((item) => !slash.query || foldText(item.label).includes(foldText(slash.query))) : [];
  // Uma opção do menu "/": na faixa só o símbolo; nas linhas, ícone e nome. A ordem é a de `filtered`,
  // a mesma usada pelas setas do teclado.
  const renderSlashItem = (item: SlashItem, bar: boolean) => {
    const index = filtered.indexOf(item);
    const active = index === slashActive;
    const pick = () => { if (editor && slash) { item.run(editor, slash); setSlash(null); } };
    if (bar) return (
      <button key={item.label} type="button" role="option" aria-label={t(item.label, item.label)} title={t(item.label, item.label)} className={active ? "is-active" : undefined} onMouseDown={(event) => event.preventDefault()} onClick={pick}>{item.icon}</button>
    );
    return (
      <button key={item.label} type="button" role="option" className={active ? "is-active" : undefined} onMouseDown={(event) => event.preventDefault()} onClick={pick}>
        <SlashIcon icon={item.icon} />
        <span>{t(item.label, item.label)}</span>
      </button>
    );
  };

  return (
    <div className="rich-editor-layout" data-reminder-style={reminderPrefs.style} style={{ "--rich-reminder-font": reminderPrefs.font || "inherit", "--rich-reminder-color": reminderPrefs.color } as React.CSSProperties}>
      {outline.length > 0 && outlineOpen && (
        <nav className="rich-outline" aria-label={t("Índice", "Outline")}>
          <div className="rich-outline-header">
            <span>{t("Índice", "Outline")}</span>
            <button type="button" aria-label={t("Ocultar índice", "Hide outline")} onClick={() => setOutlineOpen(false)}>☰</button>
          </div>
          {outline.map((heading) => (
            <button key={heading.index} type="button" className="rich-outline-row" style={{ paddingLeft: (heading.level - 1) * 12 }} onMouseDown={(event) => event.preventDefault()} onClick={() => jumpTo(heading.index)}>
              {heading.text || t("(sem título)", "(untitled)")}
            </button>
          ))}
        </nav>
      )}
      {outline.length > 0 && !outlineOpen && (
        <button type="button" className="rich-outline-open" aria-label={t("Mostrar índice", "Show outline")} onClick={() => setOutlineOpen(true)}>☰</button>
      )}
    {/* Sem menu de contexto do navegador (botão direito): as ações ficam na barra e na alça. */}
    <div
      className="markdown-preview rich-editor-wrap"
      style={{ position: "relative" }}
      onContextMenu={(event) => event.preventDefault()}
      onPointerDownCapture={(event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target || !hostRef.current?.contains(target)) return;
        const picture = target.closest<HTMLElement>("figure[data-block]");
        if (!picture) {
          setFigure(null);
          return;
        }
        const block = Number(picture.getAttribute("data-block"));
        if (!Number.isInteger(block)) return;
        const currentEditor = editorRef.current;
        if (currentEditor) {
          const position = { block, offset: 0 };
          currentEditor.dispatch(setSelection(currentEditor.state, { anchor: position, focus: position }));
        }
        setFigure({ block });
      }}
    >
      {runtimeError ? <div role="alert" style={{ margin: 24, padding: 16, border: "1px solid #9d5b51", borderRadius: 8, color: "#ffd0c8", background: "#3a2523", whiteSpace: "pre-wrap" }}>
        <strong>Não foi possível abrir os recursos interativos deste Markdown.</strong>
        <div style={{ marginTop: 8 }}>{runtimeError}</div>
      </div> : <div ref={hostRef} className="rich-editor" />}
      {(selectionBox || toolbarBusy.current) && editor && (
        <div className="rich-selection-toolbar" role="toolbar" aria-label={t("Formatar", "Format")} style={{ position: "fixed", top: (selectionBox ?? lastToolbarBox.current)?.top ?? 0, left: (selectionBox ?? lastToolbarBox.current)?.left ?? 0 }}>
          {MARKS.map((item) => (
            <button key={item.label} type="button" className="rich-toolbar-btn" aria-label={t(item.label, item.label)} title={t(item.label, item.label)} onMouseDown={(event) => event.preventDefault()} onClick={() => editor.dispatch(toggleMark(editor.state, item.mark))}>
              <MenuIcon name={item.icon} />
            </button>
          ))}
          <span className="rich-toolbar-sep" />
          {onAskAi && (
            <button type="button" className="rich-toolbar-btn" aria-label={t("Pedir à IA", "Ask AI")} title={t("Pedir à IA", "Ask AI")} onMouseDown={(event) => event.preventDefault()} onClick={() => {
              const captured: AiSelection = { selection: editor.state.selection, text: selectedPlainText(editor.state.doc, editor.state.selection) };
              if (!captured.text.trim()) return;
              onAskAi({ text: captured.text, apply: (replacement) => {
                const next = replaceCapturedRange(editor.state, captured, replacement);
                if (!next) return false;
                editor.dispatch(next);
                return true;
              } });
            }}><MenuIcon name="sparkle" /></button>
          )}
          {linkDraft === null ? (
            <button type="button" className="rich-toolbar-btn" aria-label={t("Link", "Link")} title={t("Link", "Link")} onMouseDown={(event) => event.preventDefault()} onClick={() => setLinkDraft(linkAtSelection(editor.state))}><MenuIcon name="link" /></button>
          ) : (
            <input
              className="rich-link-input"
              autoFocus
              placeholder={t("Endereço do link", "Link address")}
              value={linkDraft}
              onChange={(event) => setLinkDraft(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  const href = linkDraft.trim();
                  editor.dispatch(setMarkOfType(editor.state, "link", href ? { type: "link", href } : null));
                  setLinkDraft(null);
                }
                if (event.key === "Escape") {
                  event.preventDefault();
                  setLinkDraft(null);
                }
              }}
            />
          )}
          {linkDraft !== null && (
            <button type="button" className="rich-toolbar-btn" aria-label={t("Remover link", "Remove link")} title={t("Remover link", "Remove link")} onMouseDown={(event) => event.preventDefault()} onClick={() => { editor.dispatch(setMarkOfType(editor.state, "link", null)); setLinkDraft(null); }}><MenuIcon name="close" /></button>
          )}
          <span className="rich-toolbar-sep" />
          <button type="button" className="rich-toolbar-btn" aria-label={t("Cor do texto", "Text color")} title={t("Cor do texto", "Text color")} aria-expanded={colorOpen} onMouseDown={(event) => event.preventDefault()} onClick={() => setColorOpen((open) => !open)}>
            <MenuIcon name="color" />
          </button>
          {colorOpen && (
            <div className="rich-color-row">
              {["#e5484d", "#f76b15", "#d4a72c", "#46a758", "#3e63dd", "#8e4ec6", "#8b8d98"].map((color) => (
                <button key={color} type="button" className="rich-color-swatch" aria-label={color} style={{ background: color }} onMouseDown={(event) => event.preventDefault()} onClick={() => { editor.dispatch(setMarkOfType(editor.state, "color", { type: "color", color })); setColorOpen(false); }} />
              ))}
              <button type="button" className="rich-toolbar-btn" aria-label={t("Remover cor", "Remove color")} title={t("Remover cor", "Remove color")} onMouseDown={(event) => event.preventDefault()} onClick={() => { editor.dispatch(setMarkOfType(editor.state, "color", null)); setColorOpen(false); }}><MenuIcon name="close" /></button>
            </div>
          )}
        </div>
      )}
      {selRects.map((rect, index) => (
        <div key={index} className="rich-selection-rect" style={{ position: "fixed", top: rect.top, left: rect.left, width: rect.width, height: rect.height }} />
      ))}
      {editor && current && hostRef.current && (() => {
        const host = hostRef.current;
        const bounds = cellRange ? tableBounds(current.doc.blocks, cellRange.start) : null;
        const range = cellRange && bounds && cellsInRect(current.doc.blocks, bounds, cellRange.rect) >= 2 ? cellRange : null;
        if (range) {
          const boxes = cellRangeBoxes(host, current.doc.blocks, range);
          if (!boxes.length) return null;
          return (
            <>
              {boxes.map((box, index) => (
                <div key={`cell${index}`} className="rich-selection-rect rich-cell-range" style={{ position: "fixed", top: box.top, left: box.left, width: box.width, height: box.height }} />
              ))}
              <div className="rich-figure-toolbar rich-cell-bar" role="toolbar" aria-label={t("Mesclar células", "Merge cells")} style={{ position: "fixed", top: Math.max(8, boxes[0].top - 44), left: Math.max(8, boxes[0].left) }}>
                {mergeCells(current.doc.blocks, bounds!, range.rect) !== null ? (
                  <button type="button" className="rich-figure-icon-button" title={t("Mesclar células", "Merge cells")} aria-label={t("Mesclar células", "Merge cells")} onMouseDown={(event) => event.preventDefault()} onClick={() => { editor.dispatch(mergeRectAt(editor.state, range.rect)); setCellRange(null); }}><MenuIcon name="mergeRight" /></button>
                ) : (
                  <span className="rich-cell-bar-note">{t("Imagem não se mescla com outro conteúdo", "Images can't be merged with other content")}</span>
                )}
                <button type="button" className="rich-figure-icon-button" title={t("Cancelar seleção", "Cancel selection")} aria-label={t("Cancelar seleção", "Cancel selection")} onMouseDown={(event) => event.preventDefault()} onClick={() => setCellRange(null)}><MenuIcon name="close" /></button>
              </div>
            </>
          );
        }
        // Clique numa célula mesclada: a barra oferece separar (até a próxima ação).
        if (!splitOpen) return null;
        const focus = current.doc.blocks[current.selection.focus.block];
        const merged = !!focus?.table && ((focus.table.rowspan ?? 1) > 1 || (focus.table.colspan ?? 1) > 1);
        const el = merged ? host.querySelector<HTMLElement>(`table[data-table] [data-block="${current.selection.focus.block}"]`) : null;
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        return (
          <div className="rich-figure-toolbar rich-cell-bar" role="toolbar" aria-label={t("Célula mesclada", "Merged cell")} style={{ position: "fixed", top: Math.max(8, rect.top - 44), left: Math.max(8, rect.left) }}>
            <button type="button" className="rich-figure-icon-button" title={t("Separar células", "Split cells")} aria-label={t("Separar células", "Split cells")} onMouseDown={(event) => event.preventDefault()} onClick={() => { editor.dispatch(splitCellAtCursor(editor.state)); setSplitOpen(false); }}><MenuIcon name="split" /></button>
            <button type="button" className="rich-figure-icon-button" title={t("Fechar", "Close")} aria-label={t("Fechar", "Close")} onMouseDown={(event) => event.preventDefault()} onClick={() => setSplitOpen(false)}><MenuIcon name="close" /></button>
          </div>
        );
      })()}
      {table && editor && current && table.cols.map((col) => (
        <button key={`c${col.index}`} type="button" className="rich-table-handle rich-table-handle-col" aria-label={t("Opções da coluna", "Column options")} style={{ position: "fixed", top: col.top, left: col.left, width: col.width, height: 10 }} onMouseDown={(event) => event.preventDefault()} onClick={(event) => { const rect = event.currentTarget.getBoundingClientRect(); setTableMenu({ kind: "column", index: col.index, top: rect.bottom + 6, left: rect.left }); }} />
      ))}
      {table && editor && current && table.rows.map((row) => (
        <button key={`r${row.index}`} type="button" className="rich-table-handle rich-table-handle-row" aria-label={t("Opções da linha", "Row options")} style={{ position: "fixed", top: row.top, left: row.left, width: 10, height: row.height }} onMouseDown={(event) => event.preventDefault()} onClick={(event) => { const rect = event.currentTarget.getBoundingClientRect(); setTableMenu({ kind: "row", index: row.index, top: rect.bottom + 6, left: rect.left }); }} />
      ))}
      {table && editor && current && table.cols.map((col) => (
        <div key={`rc${col.index}`} className="rich-table-resize rich-table-resize-col" role="separator" aria-label={t("Largura da coluna", "Column width")} style={{ position: "fixed", top: table.box.top, left: col.right - 3, width: 6, height: table.box.height }} onPointerDown={(event) => startLineResize(event, "col", col.index, col.width)} />
      ))}
      {table && editor && current && table.rows.filter((row) => row.cell >= 0).map((row) => (
        <div key={`rr${row.index}`} className="rich-table-resize rich-table-resize-row" role="separator" aria-label={t("Altura da linha", "Row height")} style={{ position: "fixed", top: row.bottom - 3, left: table.box.left, width: table.box.width, height: 6 }} onPointerDown={(event) => startLineResize(event, "row", row.index, row.height)} />
      ))}
      {tableMenu && editor && (
        <div className="rich-block-menu" role="menu" style={{ position: "fixed", top: tableMenu.top, left: tableMenu.left }}>
          {tableMenu.kind === "column" ? (
            <>
              <button type="button" onClick={() => { editor.dispatch(tableInsert(editor.state, "column", tableMenu.index, true)); setTableMenu(null); }}>{t("Inserir coluna à esquerda", "Insert column left")}</button>
              <button type="button" onClick={() => { editor.dispatch(tableInsert(editor.state, "column", tableMenu.index, false)); setTableMenu(null); }}>{t("Inserir coluna à direita", "Insert column right")}</button>
              <button type="button" onClick={() => { editor.dispatch(setTableLineSize(editor.state, "col", tableMenu.index, null, true)); setTableMenu(null); }}>{t("Largura automática", "Automatic width")}</button>
              <button type="button" onClick={() => { editor.dispatch(tableRemove(editor.state, "column", tableMenu.index)); setTableMenu(null); }}>{t("Remover coluna", "Delete column")}</button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => { editor.dispatch(tableInsert(editor.state, "row", tableMenu.index, true)); setTableMenu(null); }}>{t("Inserir linha acima", "Insert row above")}</button>
              <button type="button" onClick={() => { editor.dispatch(tableInsert(editor.state, "row", tableMenu.index, false)); setTableMenu(null); }}>{t("Inserir linha abaixo", "Insert row below")}</button>
              <button type="button" onClick={() => { editor.dispatch(setTableLineSize(editor.state, "row", tableMenu.index, null, true)); setTableMenu(null); }}>{t("Altura automática", "Automatic height")}</button>
              <button type="button" onClick={() => { editor.dispatch(tableRemove(editor.state, "row", tableMenu.index)); setTableMenu(null); }}>{t("Remover linha", "Delete row")}</button>
            </>
          )}
        </div>
      )}
      {figure && editor && (() => {
        const el = hostRef.current?.querySelector<HTMLElement>(`[data-block="${figure.block}"]`);
        const atom = editor.state.doc.blocks[figure.block]?.atom;
        if (!el || !atom) return null;
        const rect = el.getBoundingClientRect();
        const set = (patch: Record<string, string | number | null>) => editor.dispatch(setAtomAttrs(editor.state, figure.block, patch));
        const crop = typeof atom.attrs.crop === "string" ? atom.attrs.crop.split(",").map(Number) : [0, 0, 0, 0];
        const width = Number(atom.attrs.width) || Math.round(rect.width);
        const setCrop = (index: number, value: number) => {
          const next = [...crop];
          next[index] = Math.min(90, Math.max(0, value));
          set({ crop: next.some((item) => item) ? next.join(",") : null });
        };
        return typeof document === "undefined" ? null : createPortal(
          <div className="microblog-image-editor-overlay">
            <div className="rich-figure-toolbar" role="toolbar" aria-label={t("Editar imagem", "Edit image")} style={{ position: "fixed", top: Math.max(8, rect.top - 44), left: Math.max(8, rect.left) }}>
              <label className="rich-figure-icon-button" title={t("Largura", "Width")}>
                <MenuIcon name="width" />
                <span className="rich-visually-hidden">{t("Largura", "Width")}</span>
                <input type="range" min={80} max={900} step={10} value={width} onChange={(event) => set({ width: Number(event.currentTarget.value) })} />
              </label>
              <button type="button" className="rich-figure-icon-button" title={t("Girar", "Rotate")} aria-label={t("Girar", "Rotate")} onClick={() => set({ rotation: ((Number(atom.attrs.rotation) || 0) + 90) % 360 })}><MenuIcon name="rotate" /></button>
              <button type="button" className="rich-figure-icon-button" aria-pressed={cropMode} title={cropMode ? t("Concluir recorte", "Done cropping") : t("Recortar", "Crop")} aria-label={cropMode ? t("Concluir recorte", "Done cropping") : t("Recortar", "Crop")} onClick={() => setCropMode((value) => !value)}><MenuIcon name="crop" /></button>
              <button type="button" className="rich-figure-icon-button" aria-pressed={Boolean(atom.attrs.card)} title={t("Card", "Card")} aria-label={t("Card", "Card")} onClick={() => set({ card: atom.attrs.card ? null : "1" })}><MenuIcon name="card" /></button>
              <button type="button" className="rich-figure-icon-button" aria-pressed={Boolean(atom.attrs.hideCaption)} title={atom.attrs.hideCaption ? t("Mostrar legenda", "Show caption") : t("Tirar legenda", "Hide caption")} aria-label={atom.attrs.hideCaption ? t("Mostrar legenda", "Show caption") : t("Tirar legenda", "Hide caption")} onClick={() => set({ hideCaption: atom.attrs.hideCaption ? null : "1" })}><MenuIcon name="caption" /></button>
              <input type="text" className="rich-figure-title-input" aria-label={t("Título da imagem", "Image title")} placeholder={t("Título da imagem", "Image title")} value={String(atom.attrs.caption ?? "")} onChange={(event) => set({ caption: event.currentTarget.value })} />
              <button type="button" className="rich-figure-icon-button" title={t("Redefinir", "Reset")} aria-label={t("Redefinir", "Reset")} onClick={() => set({ width: null, rotation: 0, crop: null })}><MenuIcon name="reset" /></button>
            </div>
            {cropMode && (() => {
              // Recorte medido na imagem sem girar; as alças e a área tracejada seguem a rotação.
              const rotation = Number(atom.attrs.rotation) || 0;
              const frame = figureFrame(el.querySelector("img") ?? el, rotation);
              const w = frame.w;
              const h = frame.h;
              const left = -w / 2 + (crop[3] / 100) * w;
              const right = w / 2 - (crop[1] / 100) * w;
              const top = -h / 2 + (crop[0] / 100) * h;
              const bottom = h / 2 - (crop[2] / 100) * h;
              const middle = frame.toScreen((left + right) / 2, (top + bottom) / 2);
              const sides = [
                { index: 0, name: "top", point: frame.toScreen((left + right) / 2, top), horizontal: true },
                { index: 1, name: "right", point: frame.toScreen(right, (top + bottom) / 2), horizontal: false },
                { index: 2, name: "bottom", point: frame.toScreen((left + right) / 2, bottom), horizontal: true },
                { index: 3, name: "left", point: frame.toScreen(left, (top + bottom) / 2), horizontal: false },
              ];
              const start = (index: number) => (event: React.PointerEvent) => {
                event.preventDefault();
                const move = (moveEvent: PointerEvent) => {
                  const p = frame.toLocal(moveEvent.clientX, moveEvent.clientY);
                  const percent = index === 0 ? ((p.y + h / 2) / h) * 100
                    : index === 2 ? ((h / 2 - p.y) / h) * 100
                    : index === 3 ? ((p.x + w / 2) / w) * 100
                    : ((w / 2 - p.x) / w) * 100;
                  setCrop(index, Math.round(percent));
                };
                const up = () => {
                  window.removeEventListener("pointermove", move);
                  window.removeEventListener("pointerup", up);
                };
                window.addEventListener("pointermove", move);
                window.addEventListener("pointerup", up);
              };
              const visibleW = Math.max(0, right - left);
              const visibleH = Math.max(0, bottom - top);
              return (
                <>
                  <div className="rich-crop-area" style={{ position: "fixed", left: middle.x - visibleW / 2, top: middle.y - visibleH / 2, width: visibleW, height: visibleH, transform: `rotate(${rotation}deg)` }} />
                  {sides.map((side) => (
                    <div key={side.name} className={`rich-crop-handle rich-crop-${side.name}`} role="separator" aria-label={t("Recortar borda", "Crop edge")} onPointerDown={start(side.index)} style={{ position: "fixed", left: side.point.x - (side.horizontal ? 18 : 4), top: side.point.y - (side.horizontal ? 4 : 18), width: side.horizontal ? 36 : 8, height: side.horizontal ? 8 : 36, transform: `rotate(${rotation}deg)`, cursor: side.horizontal ? "ns-resize" : "ew-resize" }} />
                  ))}
                </>
              );
            })()}
            {(() => {
              // Alças de largura nas laterais e no canto, na posição girada da imagem.
              const rotation = Number(atom.attrs.rotation) || 0;
              const frame = figureFrame(el.querySelector("img") ?? el, rotation);
              return [
                { name: "right", p: frame.toScreen(frame.w / 2, 0), sign: 1 },
                { name: "left", p: frame.toScreen(-frame.w / 2, 0), sign: -1 },
                { name: "corner", p: frame.toScreen(frame.w / 2, frame.h / 2), sign: 1 },
              ].map((handle) => (
                <div
                  key={handle.name}
                  className={`rich-figure-resize rich-figure-resize-${handle.name}`}
                  role="separator"
                  aria-label={t("Redimensionar imagem", "Resize image")}
                  style={{ position: "fixed", top: handle.p.y - 5, left: handle.p.x - 5 }}
                  onPointerDown={(event) => {
                    event.preventDefault();
                    const startLocal = frame.toLocal(event.clientX, event.clientY);
                    const startWidth = width;
                    const move = (moveEvent: PointerEvent) => {
                      const p = frame.toLocal(moveEvent.clientX, moveEvent.clientY);
                      set({ width: Math.max(80, Math.round(startWidth + handle.sign * (p.x - startLocal.x))) });
                    };
                    const up = () => {
                      window.removeEventListener("pointermove", move);
                      window.removeEventListener("pointerup", up);
                    };
                    window.addEventListener("pointermove", move);
                    window.addEventListener("pointerup", up);
                  }}
                />
              ));
            })()}
          </div>,
          document.body,
        );
      })()}
      {action && editor && <ActionPanel key={action.block} editor={editor} block={action.block} top={action.top} left={action.left} t={t} onClose={() => setAction(null)} listFiles={listFiles} />}
      <ReminderBanner editor={editor} t={t} prefs={reminderPrefs} />
      {embedInput && editor && (
        <div className="rich-figure-toolbar rich-embed-input" role="dialog" aria-label={t("Link embutido", "Embedded link")} style={{ position: "fixed", top: embedInput.top, left: embedInput.left }}>
          <input autoFocus type="url" className="rich-embed-url" placeholder={t("Cole o endereço: YouTube, Vimeo, Spotify, SoundCloud, arquivo de vídeo/áudio ou site", "Paste the address: YouTube, Vimeo, Spotify, SoundCloud, video/audio file or site")} value={embedDraft} onChange={(event) => setEmbedDraft(event.currentTarget.value)} onKeyDown={(event) => {
            if (event.key === "Escape") setEmbedInput(null);
            if (event.key === "Enter" && embedDraft.trim()) {
              editor.dispatch(insertAtomAfterCaret(editor.state, { type: "embed", attrs: { url: embedDraft.trim(), kind: "auto" } }));
              setEmbedInput(null);
            }
          }} />
          <button type="button" className="rich-figure-icon-button" title={t("Fechar", "Close")} aria-label={t("Fechar", "Close")} onMouseDown={(event) => event.preventDefault()} onClick={() => setEmbedInput(null)}><MenuIcon name="close" /></button>
        </div>
      )}
      {embedEdit && editor && current?.doc.blocks[embedEdit.block]?.atom?.type === "embed" && (() => {
        const atom = current.doc.blocks[embedEdit.block].atom!;
        const kind = typeof atom.attrs.kind === "string" ? atom.attrs.kind : "auto";
        return (
          <div className="rich-figure-toolbar rich-embed-bar" role="toolbar" aria-label={t("Link embutido", "Embedded link")} style={{ position: "fixed", top: embedEdit.top, left: embedEdit.left }}>
            <select aria-label={t("Tipo do link", "Link type")} title={t("Tipo do link", "Link type")} value={kind} onChange={(event) => editor.dispatch(setAtomAttrs(editor.state, embedEdit.block, { kind: event.currentTarget.value }))}>
              <option value="auto">{t("Detectar", "Detect")}</option>
              <option value="video">{t("Vídeo", "Video")}</option>
              <option value="audio">{t("Áudio", "Audio")}</option>
              <option value="site">{t("Site", "Site")}</option>
            </select>
            <input type="url" className="rich-embed-url" aria-label={t("Endereço", "Address")} value={String(atom.attrs.url ?? "")} onChange={(event) => editor.dispatch(setAtomAttrs(editor.state, embedEdit.block, { url: event.currentTarget.value }))} />
            <button type="button" className="rich-figure-icon-button" title={t("Fechar", "Close")} aria-label={t("Fechar", "Close")} onMouseDown={(event) => event.preventDefault()} onClick={() => setEmbedEdit(null)}><MenuIcon name="close" /></button>
          </div>
        );
      })()}
      {imagePickAt && editor && (
        <div className="rich-emoji-picker rich-image-picker" role="dialog" aria-label={t("Imagens do documento", "Document images")} style={{ position: "fixed", top: imagePickAt.top, left: imagePickAt.left }}>
          {images.length === 0 ? (
            <span className="rich-image-picker-empty">{t("Nenhuma imagem na pasta do documento", "No images in the document folder")}</span>
          ) : images.map((image) => {
            const name = image.relativePath.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "";
            return (
              <button key={image.relativePath} type="button" className="rich-image-picker-item" title={name} aria-label={name} onMouseDown={(event) => event.preventDefault()} onClick={() => { editor.dispatch(insertAtomAfterCaret(editor.state, { type: "figure", attrs: { src: image.relativePath, alt: name, caption: name } })); setImagePickAt(null); }}>
                <img src={image.dataUrl} alt="" />
                <span>{name}</span>
              </button>
            );
          })}
          <button type="button" className="rich-image-picker-close" aria-label={t("Fechar", "Close")} onMouseDown={(event) => event.preventDefault()} onClick={() => setImagePickAt(null)}>×</button>
        </div>
      )}
      {emojiAt && editor && (
        <div ref={emojiPickerRef} className="rich-emoji-picker" role="dialog" aria-label={t("Emoji", "Emoji")} style={{ position: "fixed", top: emojiAt.top, left: emojiAt.left }}>
          <input autoFocus className="rich-emoji-search" aria-label={t("Buscar emoji", "Search emoji")} placeholder={t("Buscar emoji…", "Search emoji…")} value={emojiSearch} onChange={(event) => setEmojiSearch(event.currentTarget.value)} />
          <div className="rich-emoji-grid">{groupEmojis(EMOJI_CHOICES.filter((emoji) => !emojiSearch || emoji.includes(emojiSearch) || emojiCategory(emoji).toLocaleLowerCase().includes(emojiSearch.toLocaleLowerCase()))).map(([category, emojis]) => <section key={category} className="rich-emoji-category"><strong>{category}</strong><div>{emojis.map((emoji) => <button key={emoji} type="button" className="rich-emoji-item" aria-label={emoji} onMouseDown={(event) => event.preventDefault()} onClick={() => { editor.dispatch(insertText(editor.state, emoji)); setEmojiAt(null); }}>{emoji}</button>)}</div></section>)}</div>
        </div>
      )}
      {findOpen && editor && current && (
        <div className="rich-find-bar" role="search" aria-label={t("Localizar e substituir", "Find and replace")}>
          <input autoFocus placeholder={t("Localizar", "Find")} value={findText} onChange={(event) => setFindText(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Escape") setFindOpen(false); }} />
          <span>{matches.length ? `${matches.length} ${t("ocorrências", "matches")}` : t("0", "0")}</span>
          <input placeholder={t("Substituir por", "Replace with")} value={replaceText} onChange={(event) => setReplaceText(event.currentTarget.value)} />
          <button type="button" disabled={!matches.length} onClick={() => editor.dispatch(replaceMatch(editor.state, matches[0], replaceText))}>{t("Substituir", "Replace")}</button>
          <button type="button" disabled={!matches.length} onClick={() => { let next = editor.state; for (const match of [...matches].reverse()) next = replaceMatch(next, match, replaceText); editor.dispatch(next); }}>{t("Tudo", "All")}</button>
          <button type="button" aria-label={t("Fechar", "Close")} onClick={() => setFindOpen(false)}>×</button>
        </div>
      )}
      {shownGrip && editor && (
        <button
          type="button"
          className="rich-block-grip"
          aria-label={t("Opções do bloco; arraste para mover", "Block options; drag to move")}
          title={t("Clique para opções; arraste para mover", "Click for options; drag to move")}
          style={{ position: "absolute", top: shownGrip.top, left: shownGrip.left }}
          onMouseDown={(event) => event.preventDefault()}
          onPointerDown={(event) => startGripDrag(event, shownGrip.block)}
          onClick={(event) => {
            if (Date.now() - justDragged.current < 300) return;
            openBlockMenu(event.currentTarget, shownGrip.block);
          }}
        >
          ⠿
        </button>
      )}
      {drag && (
        <div className="rich-drop-line" style={{ position: "absolute", top: drag.line, left: drag.left, width: drag.width }} />
      )}
      {blockMenu && editor && (() => {
        const index = blockMenu.block;
        const source = editor.state.doc.blocks[index];
        if (!source) return null;
        // Blocos sem texto (imagem, botão, lembrete, equação, índice, divisor) têm só as ações comuns.
        const atomic = source.kind === "atom" || source.kind === "divider" || source.kind === "toc";
        // Tipo de texto muda um bloco só: não se aplica a uma tabela inteira (que é a unidade da alça).
        const textual = !atomic && !source.table;
        const finish = (action: () => void) => () => {
          action();
          setBlockMenu(null);
        };
        const caretAt = (state: EditorState, offset = 0) =>
          setSelection(state, { anchor: { block: index, offset }, focus: { block: index, offset } });
        const wholeBlock = (state: EditorState) => {
          const length = blockText(state.doc.blocks[index]).length;
          return setSelection(state, { anchor: { block: index, offset: 0 }, focus: { block: index, offset: length } });
        };
        const setType = (patch: Partial<TextBlock>) => editor.dispatch(patchBlocks(caretAt(editor.state), patch));
        // Insere um bloco novo abaixo deste, já com o formato dado; o cursor vai para ele.
        const addBelow = (patch: Partial<TextBlock>) => {
          const next = insertParagraphBelow(editor.state, index);
          editor.dispatch(patchBlocks(next, patch));
        };
        // Atômicos (imagem, equação, botão, lembrete) entram depois deste bloco.
        const atomBelow = (atom: NonNullable<TextBlock["atom"]>) => editor.dispatch(insertAtomAfterCaret(caretAt(editor.state, blockText(source).length), atom));
        // Imagem e link embutido abrem o seletor do editor, que insere depois do cursor.
        const pickFor = (eventName: string) => {
          editor.dispatch(caretAt(editor.state, blockText(source).length));
          window.dispatchEvent(new CustomEvent(eventName));
        };
        // Recortar copia o Markdown e só então remove; se a cópia falhar, o bloco fica.
        const cut = () => {
          const doc = editor.state.doc;
          copyRich(blockMarkdown(doc, index), blockHtml(doc, index))
            .then(() => {
              if (editor.state.doc === doc) editor.dispatch(removeBlock(editor.state, index));
            })
            .catch(() => undefined);
        };
        // Botões com tooltip próprio (o menu corta o texto nativo do navegador).
        const tip = (label: string) => ({
          "aria-label": label,
          onMouseEnter: (event: React.MouseEvent<HTMLElement>) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setMenuTip({ text: label, top: rect.bottom + 6, left: rect.left + rect.width / 2 });
          },
          onMouseLeave: () => setMenuTip(null),
        });
        const headingLevel = source.kind === "heading" ? (source.level ?? 1) : 0;
        const current = (active: boolean) => ({ role: "menuitemradio" as const, "aria-checked": active, className: active ? "is-current" : undefined });
        const align = source.align ?? "left";
        const alignItems: Array<[string, string, string]> = [["left", "Alinhar à esquerda", "Align left"], ["center", "Centralizar", "Align center"], ["right", "Alinhar à direita", "Align right"]];
        const colors = ["#e5484d", "#f76b15", "#d4a72c", "#46a758", "#3e63dd", "#8e4ec6", "#8b8d98"];
        const grid = 8;
        const hover = gridHover ?? { r: 0, c: 0 };
        return (
          <>
          <div className="rich-block-menu" role="menu" style={blockMenuPlacement(blockMenu)}>
            {textual && (
              <>
                <div className="rich-block-menu-bar" role="group" aria-label={t("Formatação do bloco", "Block formatting")}>
                  <button type="button" {...tip(t("Texto", "Text"))} {...current(source.kind !== "heading" && !source.list && !source.quote && !source.callout)} onClick={finish(() => setType({ kind: "paragraph", level: undefined, list: undefined, quote: undefined, callout: undefined }))}>T</button>
                  {[1, 2, 3, 4, 5].map((level) => (
                    <button key={level} type="button" {...tip(`${t("Título", "Heading")} ${level}`)} {...current(headingLevel === level)} onClick={finish(() => setType({ kind: "heading", level, list: undefined, quote: undefined }))}>H{level}</button>
                  ))}
                  <button type="button" {...tip(t("Lista numerada", "Numbered list"))} {...current(source.list?.type === "ordered")} onClick={finish(() => setType({ kind: "paragraph", level: undefined, quote: undefined, list: source.list?.type === "ordered" ? undefined : { type: "ordered" } }))}>1.</button>
                  <button type="button" {...tip(t("Lista com marcadores", "Bulleted list"))} {...current(source.list?.type === "bullet")} onClick={finish(() => setType({ kind: "paragraph", level: undefined, quote: undefined, list: source.list?.type === "bullet" ? undefined : { type: "bullet" } }))}>•</button>
                  <button type="button" {...tip(t("Lista de tarefas", "Task list"))} {...current(source.list?.type === "task")} onClick={finish(() => setType({ kind: "paragraph", level: undefined, quote: undefined, list: source.list?.type === "task" ? undefined : { type: "task", checked: false } }))}>☑</button>
                  <button type="button" {...tip(t("Citação", "Quote"))} {...current(Boolean(source.quote))} onClick={finish(() => setType({ kind: "paragraph", level: undefined, list: undefined, quote: source.quote ? undefined : true }))}>❝</button>
                  <button type="button" {...tip(t("Callout", "Callout"))} {...current(Boolean(source.callout))} onClick={finish(() => setType({ kind: "paragraph", level: undefined, list: undefined, quote: undefined, callout: source.callout ? undefined : { emoji: "💡" } }))}>▭</button>
                  <button type="button" {...tip(t("Divisor", "Divider"))} onClick={finish(() => editor.dispatch(insertBlockAfterCaret(caretAt(editor.state, blockText(source).length), { kind: "divider", runs: [] }, 0)))}>―</button>
                </div>
                <div className="rich-block-menu-sep" role="separator" />
                <div className="rich-block-menu-item">
                  <button type="button" role="menuitem"><MenuIcon name="align" />{t("Alinhar e recuar", "Indent and align")}<span className="rich-menu-arrow">›</span></button>
                  <div className="rich-block-submenu" role="menu">
                    {alignItems.map(([value, pt, en]) => (
                      <button key={value} type="button" {...current(align === value)} onClick={finish(() => setType({ align: value }))}>{t(pt, en)}</button>
                    ))}
                    <div className="rich-block-menu-sep" role="separator" />
                    <button type="button" onClick={finish(() => setType({ indent: Math.min(6, (source.indent ?? 0) + 1) }))}><MenuIcon name="indent" />{t("Aumentar recuo", "Increase indent")}</button>
                    <button type="button" disabled={!source.indent} onClick={finish(() => setType({ indent: Math.max(0, (source.indent ?? 0) - 1) || undefined }))}><MenuIcon name="indent" />{t("Diminuir recuo", "Decrease indent")}</button>
                  </div>
                </div>
                <div className="rich-block-menu-item">
                  <button type="button" role="menuitem"><MenuIcon name="color" />{t("Cor", "Color")}<span className="rich-menu-arrow">›</span></button>
                  <div className="rich-block-submenu" role="menu">
                    <div className="rich-menu-label">{t("Cor do texto", "Text color")}</div>
                    <div className="rich-menu-swatches">
                      {colors.map((color) => (
                        <button key={color} type="button" className="rich-color-swatch" aria-label={color} style={{ background: color }} onClick={finish(() => editor.dispatch(setMarkOfType(wholeBlock(editor.state), "color", { type: "color", color })))} />
                      ))}
                    </div>
                    <button type="button" onClick={finish(() => editor.dispatch(setMarkOfType(wholeBlock(editor.state), "color", null)))}><MenuIcon name="reset" />{t("Cor padrão", "Default color")}</button>
                  </div>
                </div>
                <div className="rich-block-menu-sep" role="separator" />
              </>
            )}
            <button type="button" onClick={finish(() => void copyRich(blockMarkdown(editor.state.doc, index), blockHtml(editor.state.doc, index)).catch(() => undefined))}><MenuIcon name="copy" />{t("Copiar", "Copy")}</button>
            {!atomic && <button type="button" onClick={finish(cut)}><MenuIcon name="scissors" />{t("Recortar", "Cut")}</button>}
            {source.table && (
              <>
                {/* Ações de mesclagem agem sobre a célula do menu (o cursor vai para ela antes). */}
                <button type="button" onClick={finish(() => editor.dispatch(mergeCellWith(caretAt(editor.state), "right")))}><MenuIcon name="mergeRight" />{t("Mesclar com a célula à direita", "Merge with cell right")}</button>
                <button type="button" onClick={finish(() => editor.dispatch(mergeCellWith(caretAt(editor.state), "down")))}><MenuIcon name="mergeDown" />{t("Mesclar com a célula abaixo", "Merge with cell below")}</button>
                <button type="button" onClick={finish(() => editor.dispatch(splitCellAtCursor(caretAt(editor.state))))}><MenuIcon name="split" />{t("Separar células", "Split cells")}</button>
                <div className="rich-block-menu-sep" role="separator" />
              </>
            )}
            <button type="button" onClick={finish(() => editor.dispatch(duplicateBlock(editor.state, index)))}><MenuIcon name="duplicate" />{t("Duplicar", "Duplicate")}</button>
            <div className="rich-block-menu-item">
              <button type="button" role="menuitem"><MenuIcon name="plus" />{t("Adicionar abaixo", "Add below")}<span className="rich-menu-arrow">›</span></button>
              <div className="rich-block-submenu rich-block-submenu-wide" role="menu">
                <div className="rich-block-menu-bar" role="group" aria-label={t("Básico", "Basic")}>
                  <button type="button" {...tip(t("Texto", "Text"))} onClick={finish(() => addBelow({ kind: "paragraph", level: undefined }))}>T</button>
                  {[1, 2, 3, 4, 5].map((level) => (
                    <button key={level} type="button" {...tip(`${t("Título", "Heading")} ${level}`)} onClick={finish(() => addBelow({ kind: "heading", level }))}>H{level}</button>
                  ))}
                  <button type="button" {...tip(t("Lista numerada", "Numbered list"))} onClick={finish(() => addBelow({ list: { type: "ordered" } }))}>1.</button>
                  <button type="button" {...tip(t("Lista com marcadores", "Bulleted list"))} onClick={finish(() => addBelow({ list: { type: "bullet" } }))}>•</button>
                  <button type="button" {...tip(t("Lista de tarefas", "Task list"))} onClick={finish(() => addBelow({ list: { type: "task", checked: false } }))}>☑</button>
                  <button type="button" {...tip(t("Citação", "Quote"))} onClick={finish(() => addBelow({ quote: true }))}>❝</button>
                  <button type="button" {...tip(t("Callout", "Callout"))} onClick={finish(() => addBelow({ callout: { emoji: "💡" } }))}>▭</button>
                  <button type="button" {...tip(t("Divisor", "Divider"))} onClick={finish(() => editor.dispatch(insertBlockAfterCaret(caretAt(editor.state, blockText(source).length), { kind: "divider", runs: [] }, 0)))}>―</button>
                </div>
                <div className="rich-block-menu-sep" role="separator" />
                <div className="rich-menu-label">{t("Comum", "Common")}</div>
                <button type="button" onClick={finish(() => addBelow({ list: { type: "task", checked: false } }))}><MenuIcon name="task" />{t("Tarefa", "Task")}</button>
                <button type="button" onClick={finish(() => pickFor("rich-editor:image"))}><MenuIcon name="image" />{t("Imagem", "Image")}</button>
                <button type="button" onClick={finish(() => pickFor("rich-editor:embed"))}><MenuIcon name="video" />{t("Vídeo ou arquivo", "Video or file")}</button>
                <div className="rich-block-menu-item">
                  <button type="button" role="menuitem"><MenuIcon name="table" />{t("Tabela", "Table")}<span className="rich-menu-arrow">›</span></button>
                  <div className="rich-block-submenu" role="menu" onMouseLeave={() => setGridHover(null)}>
                    <div className="rich-menu-label">{t("Inserir tabela", "Insert table")} {gridHover ? `${gridHover.r + 1} × ${gridHover.c + 1}` : ""}</div>
                    <div className="rich-table-grid">
                      {Array.from({ length: grid * grid }, (_, cell) => {
                        const r = Math.floor(cell / grid);
                        const c = cell % grid;
                        return (
                          <button key={cell} type="button" aria-label={`${r + 1} × ${c + 1}`} className={r <= hover.r && c <= hover.c && gridHover ? "is-on" : undefined} onMouseEnter={() => setGridHover({ r, c })} onClick={finish(() => { addBelow({}); editor.dispatch(insertTable(editor.state, r + 1, c + 1)); })} />
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div className="rich-block-menu-item">
                  <button type="button" role="menuitem"><MenuIcon name="columns" />{t("Colunas", "Columns")}<span className="rich-menu-arrow">›</span></button>
                  <div className="rich-block-submenu" role="menu">
                    <div className="rich-menu-label">{t("Número de colunas", "Number of columns")}</div>
                    {[2, 3, 4, 5].map((count) => (
                      <button key={count} type="button" onClick={finish(() => {
                        addBelow({ column: { index: 0 } });
                        for (let column = 1; column < count; column += 1) {
                          const next = insertParagraphBelow(editor.state, editor.state.selection.focus.block);
                          editor.dispatch(patchBlocks(next, { column: { index: column } }));
                        }
                      })}>{count} {t("colunas", "columns")}</button>
                    ))}
                  </div>
                </div>
                <button type="button" onClick={finish(() => addBelow({ callout: { emoji: "💡" } }))}><MenuIcon name="callout" />{t("Callout", "Callout")}</button>
                <button type="button" onClick={finish(() => atomBelow({ type: "math", attrs: { latex: "x^2" } }))}><MenuIcon name="math" />{t("Equação", "Equation")}</button>
                <button type="button" onClick={finish(() => atomBelow({ type: "button", attrs: { label: "Botão", href: "https://" } }))}><MenuIcon name="button" />{t("Botão", "Button")}</button>
                <button type="button" onClick={finish(() => atomBelow({ type: "reminder", attrs: { at: new Date(Date.now() + 3600000).toISOString().slice(0, 16), message: "Lembrete" } }))}><MenuIcon name="reminder" />{t("Lembrete de data", "Date reminder")}</button>
              </div>
            </div>
            <div className="rich-block-menu-sep" role="separator" />
            <button type="button" onClick={finish(() => editor.dispatch(removeBlock(editor.state, index)))}><MenuIcon name="trash" />{t("Excluir", "Delete")}</button>
          </div>
          {menuTip && <div className="rich-menu-tip" style={{ top: menuTip.top, left: menuTip.left }}>{menuTip.text}</div>}
          </>
        );
      })()}
      {slash && filtered.length > 0 && editor && (
        <div className="rich-block-menu rich-slash-menu" role="listbox" aria-label={t("Inserir bloco", "Insert block")} style={{ position: "fixed", top: slash.top, bottom: slash.bottom, left: slash.left }}>
          {slash.query ? filtered.map((item) => renderSlashItem(item, false)) : (
            <>
              <div className="rich-block-menu-bar" role="group" aria-label={t("Básico", "Basic")}>
                {filtered.filter((item) => item.group === "basic").map((item) => renderSlashItem(item, true))}
              </div>
              <div className="rich-block-menu-sep" role="separator" />
              <div className="rich-menu-label">{t("Comum", "Common")}</div>
              {filtered.filter((item) => item.group === "common").map((item) => renderSlashItem(item, false))}
            </>
          )}
        </div>
      )}
    </div>
    </div>
  );
}
