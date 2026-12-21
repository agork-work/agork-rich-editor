import { blockText, listNumbers, type Doc, type TextBlock } from "./model";
import { parseBlock, parseHtmlTable, parseTable, serializeBlock, serializeInline, serializeTable } from "./markdown";
import { parseAtom } from "./atoms";

// Documento completo em Markdown + HTML, com blocos aninhados. Os contêineres são lidos e gravados
// a partir dos atributos dos blocos: listas, citações, callouts e colunas podem conter outros blocos.

type Attrs = Pick<TextBlock, "list" | "quote" | "callout" | "column">;

const sameCallout = (a: Attrs["callout"], b: Attrs["callout"]) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Remove um atributo de contêiner, para a recursão tratar só o próximo nível.
function without(block: TextBlock, key: keyof Attrs): TextBlock {
  const copy = { ...block };
  delete copy[key];
  return copy;
}

// Marcador de um item de lista: recuo de dois espaços por nível, depois "- ", "1. " ou tarefa.
const LIST_PREFIX = (block: TextBlock, number: number) => {
  const list = block.list;
  if (!list) return "";
  const indent = "  ".repeat(block.indent ?? 0);
  if (list.type === "bullet") return `${indent}- `;
  if (list.type === "ordered") return `${indent}${number}. `;
  return `${indent}${list.checked ? "- [x] " : "- [ ] "}`;
};

// Grava uma sequência de blocos, agrupando listas, citações, callouts e colunas consecutivos.
export function serializeBlocks(blocks: TextBlock[]): string {
  const parts: string[] = [];
  let i = 0;
  while (i < blocks.length) {
    const block = blocks[i];
    if (block.table) {
      let j = i;
      while (j < blocks.length && blocks[j].table) j += 1;
      parts.push(serializeTable(blocks.slice(i, j)));
      i = j;
    } else if (block.callout) {
      let j = i;
      while (j < blocks.length && sameCallout(blocks[j].callout, block.callout)) j += 1;
      const inner = serializeBlocks(blocks.slice(i, j).map((item) => without(item, "callout")));
      const color = block.callout.color ? ` data-color="${block.callout.color}"` : "";
      parts.push(`<div class="markdown-callout" data-emoji="${block.callout.emoji}"${color}>\n\n${inner}\n\n</div>`);
      i = j;
    } else if (block.column) {
      let j = i;
      while (j < blocks.length && blocks[j].column) j += 1;
      const groups = blocks.slice(i, j);
      const columns: string[] = [];
      const indexes = [...new Set(groups.map((item) => item.column?.index ?? 0))].sort((a, b) => a - b);
      for (const index of indexes) {
        const inner = serializeBlocks(groups.filter((item) => item.column?.index === index).map((item) => without(item, "column")));
        columns.push(`<div class="markdown-column">\n\n${inner}\n\n</div>`);
      }
      parts.push(`<div class="markdown-columns">\n${columns.join("\n")}\n</div>`);
      i = j;
    } else if (block.quote) {
      let j = i;
      while (j < blocks.length && blocks[j].quote) j += 1;
      const inner = serializeBlocks(blocks.slice(i, j).map((item) => without(item, "quote")));
      parts.push(inner.split("\n").map((line) => (line ? `> ${line}` : ">")).join("\n"));
      i = j;
    } else if (block.list) {
      let j = i;
      const type = block.list.type;
      while (j < blocks.length && blocks[j].list?.type === type && !blocks[j].quote && !blocks[j].callout && !blocks[j].column) j += 1;
      const numbers = listNumbers(blocks.slice(i, j));
      const lines = blocks.slice(i, j).map((item, index) => {
        const prefix = LIST_PREFIX(item, numbers[index]);
        return `${prefix}${serializeInline(item.runs)}`;
      });
      parts.push(lines.join("\n"));
      i = j;
    } else if (block.kind === "divider") {
      parts.push("---");
      i += 1;
    } else if (block.kind === "code") {
      const fence = "```";
      const lang = block.language ?? "";
      parts.push(`${fence}${lang}\n${blockText(block)}\n${fence}`);
      i += 1;
    } else {
      parts.push(serializeBlock(block));
      i += 1;
    }
  }
  return parts.join("\n\n");
}

export function serializeDocument(doc: Doc): string {
  // Um documento sem conteúdo (um parágrafo vazio e sem formato) vira arquivo vazio.
  const only = doc.blocks[0];
  if (doc.blocks.length === 1 && only.kind === "paragraph" && only.runs.length === 0 && !only.align && !only.indent && !only.list && !only.quote && !only.callout && !only.column) {
    return "";
  }
  return serializeBlocks(doc.blocks);
}

// Procura o fechamento </div> que combina com a abertura em `start`.
function matchingClose(source: string, start: number): number {
  const tags = /<div\b[^>]*>|<\/div>/g;
  tags.lastIndex = start;
  let depth = 0;
  let match: RegExpExecArray | null;
  while ((match = tags.exec(source))) {
    if (match[0].startsWith("</")) {
      depth -= 1;
      if (depth === 0) return match.index;
    } else {
      depth += 1;
    }
  }
  return -1;
}

function parseCallout(open: string, inner: string): TextBlock[] {
  const emoji = open.match(/data-emoji="([^"]*)"/)?.[1] ?? "💡";
  const color = open.match(/data-color="([^"]*)"/)?.[1] ?? null;
  return parseDocument(inner).blocks.map((block) => ({ ...block, callout: { emoji, color } }));
}

function parseColumns(inner: string): TextBlock[] {
  const blocks: TextBlock[] = [];
  let index = 0;
  let cursor = 0;
  const opener = /<div class="markdown-column">/g;
  let match: RegExpExecArray | null;
  while ((match = opener.exec(inner))) {
    const contentStart = match.index + match[0].length;
    const close = matchingClose(inner, match.index);
    if (close < 0) break;
    const content = inner.slice(contentStart, close);
    for (const block of parseDocument(content).blocks) blocks.push({ ...block, column: { index } });
    index += 1;
    cursor = close;
    opener.lastIndex = cursor;
  }
  return blocks;
}

// Lê um trecho que não é contêiner: citação, lista, divisor ou bloco de texto.
function parseChunk(chunk: string): TextBlock[] {
  if (chunk.startsWith("<table>")) return parseHtmlTable(chunk);
  const lines = chunk.split("\n");
  if (lines.every((line) => line.startsWith(">"))) {
    const inner = lines.map((line) => line.replace(/^> ?/, "")).join("\n");
    return parseDocument(inner).blocks.map((block) => ({ ...block, quote: true }));
  }
  if (lines.length > 0 && lines.every((line) => line.trim().startsWith("|"))) return parseTable(lines);
  // Item de lista, com recuo de dois espaços por nível.
  const listLine = /^((?:  )*)(- \[( |x)\] |- |\d+\. )(.*)$/;
  if (lines.length > 0 && lines.every((line) => listLine.test(line))) {
    return lines.map((line) => {
      const match = line.match(listLine) as RegExpMatchArray;
      const level = match[1].length / 2;
      const marker = match[2];
      const block = parseBlock(match[4]);
      const indent = level ? { indent: level } : {};
      if (marker.startsWith("- [")) return { ...block, ...indent, list: { type: "task", checked: marker.includes("x") } };
      if (/^\d/.test(marker)) return { ...block, ...indent, list: { type: "ordered" } };
      return { ...block, ...indent, list: { type: "bullet" } };
    });
  }
  if (chunk.trim() === "---") return [{ kind: "divider", runs: [] }];
  if (chunk.trim() === "[[TOC]]") return [{ kind: "toc", runs: [] }];
  const atom = parseAtom(chunk);
  if (atom) return [atom];
  return [parseBlock(chunk)];
}

export function parseDocument(markdown: string): Doc {
  const blocks: TextBlock[] = [];
  let i = 0;
  while (i < markdown.length) {
    while (i < markdown.length && /\s/.test(markdown[i])) i += 1;
    if (i >= markdown.length) break;
    const rest = markdown.slice(i);
    if (rest.startsWith("```")) {
      const firstNewline = rest.indexOf("\n");
      if (firstNewline >= 0) {
        const lang = rest.slice(3, firstNewline).trim();
        const closeIndex = rest.indexOf("\n```", firstNewline);
        const bodyEnd = closeIndex >= 0 ? closeIndex : rest.length;
        const code = rest.slice(firstNewline + 1, bodyEnd);
        blocks.push({
          kind: "code",
          ...(lang ? { language: lang } : {}),
          runs: code ? [{ text: code, marks: [] }] : [],
        });
        if (closeIndex >= 0) {
          const afterFence = rest.indexOf("\n", closeIndex + 4);
          i += afterFence >= 0 ? afterFence + 1 : rest.length;
        } else {
          i = markdown.length;
        }
        continue;
      }
    }
    const callout = rest.match(/^<div class="markdown-callout"[^>]*>/);
    const columns = rest.match(/^<div class="markdown-columns">/);
    if (callout || columns) {
      const close = matchingClose(markdown, i);
      const openEnd = i + (callout ?? columns)![0].length;
      if (close < 0) break;
      const inner = markdown.slice(openEnd, close);
      blocks.push(...(callout ? parseCallout((callout)[0], inner) : parseColumns(inner)));
      i = close + "</div>".length;
      continue;
    }
    const next = markdown.indexOf("\n\n", i);
    const end = next < 0 ? markdown.length : next;
    const chunk = markdown.slice(i, end).trim();
    if (chunk) blocks.push(...parseChunk(chunk));
    i = end + 2;
  }
  return blocks.length ? { blocks } : { blocks: [{ kind: "paragraph", runs: [] }] };
}
