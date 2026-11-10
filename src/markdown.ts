import { normalizeRuns, type Mark, type Run, type TextBlock } from "./model";
import { parseAtom, serializeAtom } from "./atoms";

// Markdown + HTML do motor próprio. Parágrafos e títulos; marcas em sintaxe Markdown quando existe
// (negrito, itálico, tachado, código, link) e em HTML quando não existe (sublinhado, destaque,
// sub/sobrescrito, cor). Alinhamento e recuo ficam em style= no <p> ou <hN>.

// Ordem fixa de abertura das marcas HTML (de fora para dentro).
const HTML_TAGS: Record<string, { open: string; close: string }> = {
  underline: { open: "<u>", close: "</u>" },
  highlight: { open: "<mark>", close: "</mark>" },
  subscript: { open: "<sub>", close: "</sub>" },
  superscript: { open: "<sup>", close: "</sup>" },
};
const TOGGLES: Record<string, string> = { bold: "**", italic: "*", strike: "~~" };
// `$` também é escapado, para um cifrão de texto não virar equação inline ($...$).
const ESCAPE = /[\\*~`[<$]/g;

const same = (a: Mark, b: Mark) => JSON.stringify(a) === JSON.stringify(b);

function escapeText(text: string): string {
  return text.replace(ESCAPE, (char) => `\\${char}`);
}

function styleOf(block: TextBlock): string {
  const parts: string[] = [];
  if (block.align) parts.push(`text-align: ${block.align}`);
  if (block.indent) parts.push(`margin-left: ${block.indent * 2}em`);
  return parts.join("; ");
}

// Marca que abre (ou fecha) em torno do texto de uma run, em ordem estável.
function openMarkup(mark: Mark): string {
  if (mark.type === "link") return "[";
  if (mark.type === "color") return `<span style="color: ${mark.color}">`;
  if (mark.type === "code") return "`";
  if (mark.type === "math") return "$";
  if (mark.type in TOGGLES) return TOGGLES[mark.type];
  return HTML_TAGS[mark.type]?.open ?? "";
}

function closeMarkup(mark: Mark): string {
  if (mark.type === "link") return `](${mark.href})`;
  if (mark.type === "color") return "</span>";
  if (mark.type === "code") return "`";
  if (mark.type === "math") return "$";
  if (mark.type in TOGGLES) return TOGGLES[mark.type];
  return HTML_TAGS[mark.type]?.close ?? "";
}

// Ordem de aninhamento: marcas HTML e cor por fora, depois link, depois delimitadores Markdown.
const rank = (mark: Mark) => {
  if (mark.type === "color") return 0;
  if (mark.type in HTML_TAGS) return 1;
  if (mark.type === "link") return 2;
  if (mark.type in TOGGLES) return 3;
  return 4;
};

export function serializeInline(runs: Run[]): string {
  let out = "";
  let open: Mark[] = [];
  const closeTo = (keep: Mark[]) => {
    // Fecha do mais interno para o mais externo, até sobrar só o que continua aberto.
    while (open.length && !keep.some((mark) => same(mark, open[open.length - 1]))) {
      out += closeMarkup(open.pop() as Mark);
    }
  };
  for (const run of runs) {
    const marks = [...run.marks].sort((a, b) => rank(a) - rank(b));
    // Marca que mudou de valor (ex.: outro link) precisa fechar e reabrir.
    const kept: Mark[] = [];
    for (const mark of open) {
      if (marks.some((item) => same(item, mark))) kept.push(mark);
      else break;
    }
    closeTo(kept);
    for (const mark of marks) {
      if (!open.some((item) => same(item, mark))) {
        out += openMarkup(mark);
        open.push(mark);
      }
    }
    const isCode = run.marks.some((mark) => mark.type === "code");
    const isMath = run.marks.some((mark) => mark.type === "math");
    // Código e equação gravam o texto como está (sem escapes); a equação não aceita cifrão dentro.
    if (isCode) out += run.text.replace(/`/g, "");
    else if (isMath) out += run.text.replace(/\$/g, "");
    else out += escapeText(run.text);
  }
  closeTo([]);
  return out;
}

export function serializeBlock(block: TextBlock): string {
  if (block.kind === "divider") return "---";
  if (block.kind === "toc") return "[[TOC]]";
  if (block.kind === "atom" && block.atom) return serializeAtom(block.atom);
  const inner = serializeInline(block.runs);
  const style = styleOf(block);
  if (block.kind === "heading") {
    const level = block.level ?? 1;
    if (style) return `<h${level} style="${style}">${inner}</h${level}>`;
    return `${"#".repeat(level)} ${inner}`;
  }
  if (style || inner === "") return `<p${style ? ` style="${style}"` : ""}>${inner}</p>`;
  return inner;
}

// ---------- leitura ----------

const TAG_MARKS: Record<string, Mark["type"]> = { u: "underline", mark: "highlight", sub: "subscript", sup: "superscript" };

// Lê o texto inline e devolve as runs com as marcas de cada trecho.
export function parseInline(source: string, base: Mark[] = []): Run[] {
  const runs: Run[] = [];
  const active: Mark[] = [...base];
  let text = "";
  const flush = () => {
    if (text) runs.push({ text, marks: [...active] });
    text = "";
  };
  const toggle = (mark: Mark) => {
    flush();
    const index = active.findIndex((item) => same(item, mark));
    if (index >= 0) active.splice(index, 1);
    else active.push(mark);
  };
  let i = 0;
  while (i < source.length) {
    const rest = source.slice(i);
    if (rest.startsWith("\\") && i + 1 < source.length) {
      text += source[i + 1];
      i += 2;
      continue;
    }
    if (rest.startsWith("`")) {
      const end = source.indexOf("`", i + 1);
      if (end > i) {
        flush();
        runs.push({ text: source.slice(i + 1, end), marks: [...active, { type: "code" } as Mark] });
        i = end + 1;
        continue;
      }
    }
    // Equação inline: $...$, sem espaço logo depois do abre nem antes do fecha (para não pegar preço "$5 e $10").
    if (rest.startsWith("$")) {
      const end = source.indexOf("$", i + 1);
      const inner = end > i + 1 ? source.slice(i + 1, end) : "";
      if (inner && !/^\s|\s$|\n/.test(inner)) {
        flush();
        runs.push({ text: inner, marks: [...active, { type: "math" } as Mark] });
        i = end + 1;
        continue;
      }
    }
    if (rest.startsWith("**")) { toggle({ type: "bold" }); i += 2; continue; }
    if (rest.startsWith("~~")) { toggle({ type: "strike" }); i += 2; continue; }
    if (rest.startsWith("*")) { toggle({ type: "italic" }); i += 1; continue; }
    if (rest.startsWith("[")) {
      const match = rest.match(/^\[([^\]]*)\]\(([^)]*)\)/);
      if (match) {
        flush();
        runs.push(...parseInline(match[1], [...active, { type: "link", href: match[2] }]));
        i += match[0].length;
        continue;
      }
    }
    const tag = rest.match(/^<span style="color: ([^"]+)">/);
    if (tag) {
      flush();
      active.push({ type: "color", color: tag[1] });
      i += tag[0].length;
      continue;
    }
    if (rest.startsWith("</span>")) {
      flush();
      const index = active.map((mark) => mark.type).lastIndexOf("color");
      if (index >= 0) active.splice(index, 1);
      i += "</span>".length;
      continue;
    }
    const html = rest.match(/^<(\/?)(u|mark|sub|sup)>/);
    if (html) {
      flush();
      const mark = { type: TAG_MARKS[html[2]] } as Mark;
      if (html[1]) {
        const index = active.findIndex((item) => same(item, mark));
        if (index >= 0) active.splice(index, 1);
      } else {
        active.push(mark);
      }
      i += html[0].length;
      continue;
    }
    text += source[i];
    i += 1;
  }
  flush();
  return normalizeRuns(runs);
}

// Lê um bloco (uma "paragrafo" separada por linha em branco).
export function parseBlock(chunk: string): TextBlock {
  const heading = chunk.match(/^(#{1,5}) (.*)$/s);
  if (heading && !chunk.includes("\n")) {
    return { kind: "heading", level: heading[1].length, runs: parseInline(heading[2]) };
  }
  const htmlHeading = chunk.match(/^<h([1-5])(?: style="([^"]*)")?>([\s\S]*)<\/h\1>$/);
  if (htmlHeading) {
    return { kind: "heading", level: Number(htmlHeading[1]), runs: parseInline(htmlHeading[3]), ...styleFields(htmlHeading[2]) };
  }
  const htmlParagraph = chunk.match(/^<p(?: style="([^"]*)")?>([\s\S]*)<\/p>$/);
  if (htmlParagraph) {
    return { kind: "paragraph", runs: parseInline(htmlParagraph[2]), ...styleFields(htmlParagraph[1]) };
  }
  return { kind: "paragraph", runs: parseInline(chunk) };
}

function styleFields(style: string | undefined): Partial<TextBlock> {
  if (!style) return {};
  const align = style.match(/text-align:\s*([a-z]+)/);
  const indent = style.match(/margin-left:\s*([\d.]+)em/);
  const out: Partial<TextBlock> = {};
  if (align) out.align = align[1];
  if (indent) out.indent = Math.round(Number(indent[1]) / 2);
  return out;
}


// ---------- tabelas em Markdown ----------
// Tabela simples vai em pipes. Com células mescladas, o Markdown não tem sintaxe; grava-se HTML
// (<table> com colspan e rowspan), sem linhas em branco, para o documento continuar sendo um bloco.
export function serializeTable(cells: TextBlock[]): string {
  if (cells.some((cell) => cell.table?.rowspan || cell.table?.colspan || cell.table?.width || cell.table?.height || cell.atom)) return serializeHtmlTable(cells);
  const rows: string[][] = [];
  for (const cell of cells) {
    const row = cell.table!.row;
    rows[row] = rows[row] ?? [];
    rows[row][cell.table!.col] = serializeInline(cell.runs).replace(/\|/g, "\\|");
  }
  const cols = Math.max(1, ...rows.map((row) => row.length));
  const line = (row: string[]) => `| ${Array.from({ length: cols }, (_, col) => row[col] ?? "").join(" | ")} |`;
  const [header, ...body] = rows;
  return [line(header ?? []), `| ${Array.from({ length: cols }, () => "---").join(" | ")} |`, ...body.map(line)].join("\n");
}

function serializeHtmlTable(cells: TextBlock[]): string {
  const sorted = [...cells].sort((a, b) => a.table!.row - b.table!.row || a.table!.col - b.table!.col);
  const count = Math.max(0, ...sorted.map((cell) => cell.table!.row + (cell.table!.rowspan ?? 1)));
  // Linhas sem célula de origem (cobertas por mesclagem de cima) ainda viram <tr>, para manter a numeração.
  const rows: string[][] = Array.from({ length: count }, () => []);
  for (const cell of sorted) {
    const { row, rowspan, colspan, width, height } = cell.table!;
    const style = [width ? `width:${width}px` : "", height ? `height:${height}px` : ""].filter(Boolean).join(";");
    const attrs = `${rowspan && rowspan > 1 ? ` rowspan="${rowspan}"` : ""}${colspan && colspan > 1 ? ` colspan="${colspan}"` : ""}${style ? ` style="${style}"` : ""}`;
    const tag = row === 0 ? "th" : "td";
    const content = cell.atom ? serializeAtom(cell.atom) : serializeInline(cell.runs);
    rows[row].push(`<${tag}${attrs}>${content}</${tag}>`);
  }
  return ["<table>", ...rows.map((row) => `<tr>${row.join("")}</tr>`), "</table>"].join("\n");
}

// Lê uma tabela em HTML gravada por serializeHtmlTable. Posiciona cada célula na primeira posição livre da linha.
export function parseHtmlTable(chunk: string): TextBlock[] {
  const blocks: TextBlock[] = [];
  const taken = new Set<string>();
  const rows = chunk.match(/<tr>[\s\S]*?<\/tr>/g) ?? [];
  rows.forEach((row, rowIndex) => {
    let col = 0;
    for (const match of row.matchAll(/<(td|th)((?:\s+[a-z]+="[^"]*")*)>([\s\S]*?)<\/\1>/g)) {
      while (taken.has(`${rowIndex},${col}`)) col += 1;
      const attrs = match[2];
      const rowspan = Number(attrs.match(/rowspan="(\d+)"/)?.[1] ?? 1);
      const colspan = Number(attrs.match(/colspan="(\d+)"/)?.[1] ?? 1);
      const table: NonNullable<TextBlock["table"]> = { row: rowIndex, col };
      if (rowspan > 1) table.rowspan = rowspan;
      if (colspan > 1) table.colspan = colspan;
      const width = Number(attrs.match(/width:\s*(\d+)px/)?.[1] ?? 0);
      const height = Number(attrs.match(/height:\s*(\d+)px/)?.[1] ?? 0);
      if (width > 0) table.width = width;
      if (height > 0) table.height = height;
      // Célula com imagem (ou outro bloco atômico) grava o HTML do bloco dentro da célula.
      const atom = match[3].trim().startsWith("<figure") ? parseAtom(match[3]) : null;
      if (atom) blocks.push({ ...atom, table });
      else blocks.push({ kind: "paragraph", runs: parseInline(match[3].trim()), table });
      for (let r = rowIndex; r < rowIndex + rowspan; r += 1) for (let c = col; c < col + colspan; c += 1) taken.add(`${r},${c}`);
      col += colspan;
    }
  });
  return blocks;
}

// Lê linhas de tabela (pipes). A linha de separação (---) é descartada.
export function parseTable(lines: string[]): TextBlock[] {
  const blocks: TextBlock[] = [];
  let row = 0;
  for (const line of lines) {
    if (/^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/.test(line.trim())) continue;
    const inner = line.trim().replace(/^\|/, "").replace(/(^|[^\\])\|$/, "$1");
    const cells = inner.split(/(?<!\\)\|/);
    cells.forEach((text, col) => {
      blocks.push({ kind: "paragraph", runs: parseInline(text.trim().replace(/\\\|/g, "|")), table: { row, col } });
    });
    row += 1;
  }
  return blocks;
}
