import { figureCss } from "./atoms";
import { detectEmbed, type EmbedChoice } from "./embed";
import { listNumbers, blockText, type Doc, type Mark, type Position, type Run, type TextBlock } from "./model";
import { VARIABLE_TOKEN } from "./variables";

// Ponte entre o modelo e o DOM: renderiza o documento e converte posições nos dois sentidos.
// Cada bloco vira um elemento com data-block="índice". O texto de um bloco é a soma dos nós de
// texto dentro dele, então a posição de caractere é contada sobre esses nós.

const TAG_FOR: Record<string, string> = { paragraph: "p", divider: "hr", code: "pre" };

function wrapMark(element: HTMLElement, mark: Mark): HTMLElement {
  switch (mark.type) {
    case "bold": { const el = document.createElement("strong"); el.appendChild(element); return el; }
    case "italic": { const el = document.createElement("em"); el.appendChild(element); return el; }
    case "strike": { const el = document.createElement("s"); el.appendChild(element); return el; }
    case "underline": { const el = document.createElement("u"); el.appendChild(element); return el; }
    case "code": { const el = document.createElement("code"); el.appendChild(element); return el; }
    case "math": { const el = document.createElement("span"); el.className = "rich-inline-math"; el.appendChild(element); return el; }
    case "highlight": { const el = document.createElement("mark"); el.appendChild(element); return el; }
    case "subscript": { const el = document.createElement("sub"); el.appendChild(element); return el; }
    case "superscript": { const el = document.createElement("sup"); el.appendChild(element); return el; }
    case "link": { const el = document.createElement("a"); el.setAttribute("href", mark.href); el.appendChild(element); return el; }
    case "color": { const el = document.createElement("span"); el.style.color = mark.color; el.appendChild(element); return el; }
    default: return element;
  }
}

// Um trecho vira texto envolto nas marcas. As marcas ficam em ordem fixa, de fora para dentro.
const ORDER = ["color", "highlight", "underline", "subscript", "superscript", "link", "strike", "bold", "italic", "code", "math"];

// Valores das variáveis do documento que está sendo desenhado. `{{nome}}` continua no texto;
// o editor mostra o valor ao lado. É definido em renderDoc, então cada editor usa os próprios valores.
let variableValues: Record<string, string> = {};

// Texto com `{{nome}}`: cada referência vira um trecho marcado, com o valor no CSS (::after).
// O texto do trecho é o próprio token, então as posições do modelo não mudam.
function textWithVariables(text: string): Node {
  if (!text.includes("{{")) return document.createTextNode(text);
  const box = document.createElement("span");
  let last = 0;
  for (const match of text.matchAll(VARIABLE_TOKEN)) {
    const at = match.index ?? 0;
    if (at > last) box.appendChild(document.createTextNode(text.slice(last, at)));
    const name = match[1];
    const known = Object.prototype.hasOwnProperty.call(variableValues, name);
    const token = document.createElement("span");
    token.className = known ? "rich-var" : "rich-var rich-var-missing";
    if (known) token.setAttribute("data-value", variableValues[name]);
    token.appendChild(document.createTextNode(match[0]));
    box.appendChild(token);
    last = at + match[0].length;
  }
  if (last < text.length) box.appendChild(document.createTextNode(text.slice(last)));
  return box;
}

function runNode(run: Run): Node {
  const marks = [...run.marks].sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
  let node: Node = textWithVariables(run.text);
  for (const mark of [...marks].reverse()) {
    node = wrapMark(node as HTMLElement, mark);
  }
  return node;
}

// Índice: lista dos títulos do documento. Montado a cada renderização, então sempre está atualizado.
let tocHeadings: Array<{ level: number; text: string }> = [];
// Como o caminho de imagem vira o endereço exibido (o app troca pelo dataUrl da pasta de imagens).
let imageSource: (source: string) => string = (source) => source;
// Mudar a fonte das imagens exige redesenhar tudo (mesmo os blocos que não mudaram).
let generation = 0;
export function setImageSource(resolve: (source: string) => string): void {
  imageSource = resolve;
  generation += 1;
}

// Último desenho de cada raiz: os blocos e os elementos, para atualizar só o que mudou.
const lastRender = new WeakMap<HTMLElement, { blocks: TextBlock[]; nodes: HTMLElement[]; generation: number; variables: string }>();

function hasSpecialBlocks(blocks: TextBlock[]): boolean {
  return blocks.some((block) => block.table || block.kind === "toc");
}
function tocElement(index: number): HTMLElement {
  const el = document.createElement("nav");
  el.setAttribute("data-block", String(index));
  el.className = "rich-toc";
  el.contentEditable = "false";
  const title = document.createElement("div");
  title.className = "rich-toc-title";
  title.textContent = "Índice";
  el.appendChild(title);
  for (const heading of tocHeadings) {
    const row = document.createElement("div");
    row.className = "rich-toc-row";
    row.style.paddingLeft = `${(heading.level - 1) * 14}px`;
    row.textContent = heading.text || "(sem título)";
    el.appendChild(row);
  }
  return el;
}

// Bloco atômico: não editável; mostra o conteúdo do atributo (legenda, rótulo, data, equação).
// Conteúdo de um link incorporado: iframe (YouTube, Vimeo, Spotify, SoundCloud), vídeo ou áudio direto,
// ou um cartão de site que abre o endereço ao clicar.
function embedContent(url: string, choice: EmbedChoice): HTMLElement {
  const box = document.createElement("div");
  box.className = "rich-embed";
  const view = detectEmbed(url, choice);
  if (!view) {
    box.textContent = url || "Endereço inválido";
    return box;
  }
  if (view.mode === "iframe") {
    const frame = document.createElement("iframe");
    frame.src = view.src;
    frame.loading = "lazy";
    frame.setAttribute("allowfullscreen", "");
    frame.className = `rich-embed-frame rich-embed-${view.kind}`;
    box.appendChild(frame);
  } else if (view.mode === "video") {
    const video = document.createElement("video");
    video.controls = true;
    video.src = view.src;
    video.className = "rich-embed-video";
    box.appendChild(video);
  } else if (view.mode === "audio") {
    const audio = document.createElement("audio");
    audio.controls = true;
    audio.src = view.src;
    audio.className = "rich-embed-audio";
    box.appendChild(audio);
  } else {
    box.className = "rich-embed rich-embed-link";
    const host = document.createElement("strong");
    host.textContent = `🔗 ${view.host}`;
    const address = document.createElement("span");
    address.textContent = view.href;
    box.append(host, address);
  }
  return box;
}

function atomElement(block: TextBlock, index: number): HTMLElement {
  const atom = block.atom!;
  const a = atom.attrs;
  if (atom.type === "figure") {
    const figure = document.createElement("figure");
    figure.setAttribute("data-block", String(index));
    figure.className = a.card ? "markdown-figure markdown-figure-card" : "markdown-figure";
    figure.contentEditable = "false";
    const img = document.createElement("img");
    img.setAttribute("src", imageSource(String(a.src ?? "")));
    img.alt = String(a.alt ?? "");
    const css = figureCss(a);
    if (css) img.setAttribute("style", css);
    const caption = document.createElement("figcaption");
    caption.textContent = String(a.caption ?? "");
    caption.hidden = Boolean(a.hideCaption);
    figure.append(img, caption);
    return figure;
  }
  const el = document.createElement("div");
  el.setAttribute("data-block", String(index));
  el.setAttribute("data-atom", atom.type);
  el.contentEditable = "false";
  el.className = `rich-atom rich-atom-${atom.type}`;
  if (atom.type === "embed") {
    // Link incorporado: vídeo/áudio/iframe conforme o endereço (ou o tipo escolhido), senão um cartão de site.
    el.className = "rich-atom rich-atom-embed";
    el.replaceChildren(embedContent(String(a.url ?? ""), (a.kind as EmbedChoice) || "auto"));
  }
  else if (atom.type === "button") el.textContent = String(a.label ?? "");
  else if (atom.type === "docLink") el.textContent = `📄 ${String(a.path ?? "").split("/").pop() || String(a.label ?? "")}`;
  else if (atom.type === "reminder") {
    // Lembrete: o mesmo bloco vira card ou linha só pelo CSS (ver reminderStyle no editor).
    const icon = document.createElement("span");
    icon.className = "rich-reminder-icon";
    icon.textContent = String(a.emoji ?? "⏰");
    const message = document.createElement("span");
    message.className = "rich-reminder-message";
    message.textContent = String(a.message ?? "");
    const date = document.createElement("span");
    date.className = "rich-reminder-date";
    date.textContent = String(a.at ?? "").replace("T", " ");
    el.replaceChildren(icon, message, date);
  }
  else el.textContent = `$$${String(a.latex ?? "")}$$`;
  return el;
}

function blockElement(block: TextBlock, index: number): HTMLElement {
  if (block.kind === "atom" && block.atom) return atomElement(block, index);
  const tag = TAG_FOR[block.kind] ?? (block.kind === "heading" ? `h${block.level ?? 1}` : "p");
  const el = document.createElement(tag);
  el.setAttribute("data-block", String(index));
  if (block.kind === "code") {
    el.className = "rich-code-block";
    if (block.language) el.setAttribute("data-language", block.language);
  }
  if (block.list) el.setAttribute("data-list", block.list.type);
  if (block.list?.type === "task") el.setAttribute("data-checked", String(Boolean(block.list.checked)));
  if (block.quote) el.setAttribute("data-quote", "true");
  if (block.callout) el.setAttribute("data-callout", block.callout.emoji);
  if (block.column) el.setAttribute("data-column", String(block.column.index));
  const styles: string[] = [];
  if (block.align) styles.push(`text-align: ${block.align}`);
  if (block.indent) styles.push(`margin-left: ${block.indent * 2}em`);
  if (styles.length) el.setAttribute("style", styles.join("; "));
  if (block.kind === "divider") return el;
  if (block.kind === "toc") return tocElement(index);
  if (blockText(block).length === 0) {
    el.appendChild(document.createElement("br"));
    return el;
  }
  for (const run of block.runs) el.appendChild(runNode(run));
  if (block.kind === "code" && blockText(block).endsWith("\n")) {
    el.appendChild(document.createElement("br"));
  }
  return el;
}

// Tabela: células consecutivas viram <table>; a primeira linha é o cabeçalho.
function tableElement(blocks: TextBlock[], startIndex: number): HTMLElement {
  const table = document.createElement("table");
  table.setAttribute("data-table", "true");
  // Com colunas de largura definida, a tabela tem layout fixo e a soma das colunas como largura:
  // mexer numa coluna não empurra as da esquerda (numa tabela de 100%, o navegador redistribui tudo).
  const cols = Math.max(0, ...blocks.map((block) => block.table!.col + (block.table!.colspan ?? 1)));
  const widths: number[] = Array.from({ length: cols }, () => 0);
  for (const block of blocks) if (block.table!.width) widths[block.table!.col] = block.table!.width;
  if (widths.some((width) => width > 0)) {
    table.style.tableLayout = "fixed";
    table.style.width = `${widths.reduce((sum, width) => sum + (width || 120), 0)}px`;
  }
  // Uma linha por posição da grade, mesmo que todas as células dela sejam mescladas de cima.
  const count = Math.max(0, ...blocks.map((block) => block.table!.row + (block.table!.rowspan ?? 1)));
  const rows: HTMLElement[] = Array.from({ length: count }, () => {
    const tr = document.createElement("tr");
    table.appendChild(tr);
    return tr;
  });
  blocks.forEach((block, offset) => {
    const row = block.table!.row;
    const cell = blockElement(block, startIndex + offset);
    const tag = row === 0 ? "th" : "td";
    const replacement = document.createElement(tag);
    replacement.setAttribute("data-block", cell.getAttribute("data-block") ?? "");
    if (block.table!.rowspan && block.table!.rowspan > 1) replacement.setAttribute("rowspan", String(block.table!.rowspan));
    if (block.table!.colspan && block.table!.colspan > 1) replacement.setAttribute("colspan", String(block.table!.colspan));
    if (block.table!.width) replacement.style.width = `${block.table!.width}px`;
    if (block.table!.height) replacement.style.height = `${block.table!.height}px`;
    // Bloco atômico (imagem) fica inteiro dentro da célula, com o próprio elemento e data-block.
    if (block.atom) replacement.appendChild(cell);
    else replacement.append(...Array.from(cell.childNodes));
    rows[row].appendChild(replacement);
  });
  return table;
}

export function renderDoc(root: HTMLElement, doc: Doc, variables: Record<string, string> = {}): void {
  tocHeadings = doc.blocks.filter((block) => block.kind === "heading").map((block) => ({ level: block.level ?? 1, text: blockText(block) }));
  variableValues = variables;
  const variablesKey = JSON.stringify(variables);
  const previous = lastRender.get(root);
  // Caminho rápido: mesmo número de blocos, sem tabelas nem índice, e o editor mudou só alguns blocos.
  // Blocos que não mudaram têm o mesmo objeto (as operações preservam as referências), e são mantidos.
  const fast =
    previous &&
    previous.generation === generation &&
    previous.variables === variablesKey &&
    previous.blocks.length === doc.blocks.length &&
    previous.nodes.length === doc.blocks.length &&
    !hasSpecialBlocks(previous.blocks) &&
    !hasSpecialBlocks(doc.blocks);
  if (fast) {
    const numbers = listNumbers(doc.blocks);
    const nodes = previous.nodes.slice();
    doc.blocks.forEach((block, index) => {
      if (previous.blocks[index] !== block) {
        const el = blockElement(block, index);
        if (block.list?.type === "ordered") el.setAttribute("data-number", String(numbers[index]));
        root.replaceChild(el, nodes[index]);
        nodes[index] = el;
      } else if (block.list?.type === "ordered" && nodes[index].getAttribute("data-number") !== String(numbers[index])) {
        nodes[index].setAttribute("data-number", String(numbers[index]));
      }
    });
    lastRender.set(root, { blocks: doc.blocks, nodes, generation, variables: variablesKey });
    return;
  }
  root.replaceChildren(...nodesOf(doc));
  lastRender.set(root, { blocks: doc.blocks, nodes: Array.from(root.children) as HTMLElement[], generation, variables: variablesKey });
}

// HTML de um trecho de documento (para copiar com formatação). Não altera o índice do documento.
export function htmlOfDoc(doc: Doc): string {
  const box = document.createElement("div");
  box.append(...nodesOf(doc));
  return box.innerHTML;
}

function nodesOf(doc: Doc): HTMLElement[] {
  const nodes: HTMLElement[] = [];
  let index = 0;
  const numbers = listNumbers(doc.blocks);
  while (index < doc.blocks.length) {
    const block = doc.blocks[index];
    if (block.table) {
      let end = index;
      while (end < doc.blocks.length && doc.blocks[end].table) end += 1;
      nodes.push(tableElement(doc.blocks.slice(index, end), index));
      index = end;
    } else {
      const el = blockElement(block, index);
      // Número da lista numerada: conta os itens consecutivos do mesmo tipo.
      if (block.list?.type === "ordered") el.setAttribute("data-number", String(numbers[index]));
      nodes.push(el);
      index += 1;
    }
  }
  return nodes;
}

// Elemento de bloco que contém um nó.
function blockOf(root: HTMLElement, node: Node): HTMLElement | null {
  let current: Node | null = node;
  while (current && current !== root) {
    if (current instanceof HTMLElement && current.hasAttribute("data-block")) return current;
    current = current.parentNode;
  }
  return null;
}

// Nós de texto dentro de um bloco, em ordem.
function textNodesOf(block: HTMLElement): Text[] {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const out: Text[] = [];
  let node = walker.nextNode();
  while (node) {
    out.push(node as Text);
    node = walker.nextNode();
  }
  return out;
}

// Converte um ponto do DOM (nó e deslocamento) em posição do modelo.
export function domToPosition(root: HTMLElement, node: Node, offset: number): Position | null {
  const block = blockOf(root, node);
  if (!block) return null;
  const index = Number(block.getAttribute("data-block"));
  const texts = textNodesOf(block);
  let before = 0;
  if (node.nodeType === Node.TEXT_NODE) {
    for (const text of texts) {
      if (text === node) return { block: index, offset: before + Math.min(offset, text.data.length) };
      before += text.data.length;
    }
    return { block: index, offset: before };
  }
  // Ponto no elemento: conta o texto dos filhos antes do deslocamento.
  const children = Array.from(node.childNodes).slice(0, offset);
  for (const child of children) {
    const inside = child.nodeType === Node.TEXT_NODE ? [child as Text] : textNodesOf(child as HTMLElement);
    for (const text of inside) before += text.data.length;
  }
  return { block: index, offset: before };
}

// Converte uma posição do modelo em ponto do DOM.
export function positionToDom(root: HTMLElement, position: Position): { node: Node; offset: number } | null {
  const block = root.querySelector<HTMLElement>(`[data-block="${position.block}"]`);
  if (!block) return null;
  let remaining = position.offset;
  for (const text of textNodesOf(block)) {
    if (remaining <= text.data.length) return { node: text, offset: remaining };
    remaining -= text.data.length;
  }
  return { node: block, offset: block.childNodes.length };
}
