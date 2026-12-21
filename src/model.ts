// Modelo do documento do motor próprio. Imutável: cada operação devolve um novo estado.
// Blocos de texto têm uma lista de "runs" (trechos com o mesmo conjunto de marcas).
// Uma posição é um caminho de índices de blocos + um deslocamento de caractere dentro do bloco.

// `math`: equação inline. O texto do trecho é o LaTeX, gravado entre cifrões ($...$).
export type MarkType = "bold" | "italic" | "strike" | "underline" | "code" | "highlight" | "subscript" | "superscript" | "math";
export type Mark = { type: MarkType } | { type: "link"; href: string } | { type: "color"; color: string };

export type Run = { text: string; marks: Mark[] };

export type ListType = "bullet" | "ordered" | "task";

// Blocos aninhados são atributos do bloco de texto: uma lista é um conjunto de blocos com o mesmo
// atributo `list`; uma citação, `quote`; um callout, `callout`; uma coluna, `column`.
export type TextBlock = {
  kind: "paragraph" | "heading" | "divider" | "toc" | "atom" | "code";
  level?: number;
  language?: string;
  runs: Run[];
  align?: string | null;
  indent?: number;
  list?: { type: ListType; checked?: boolean };
  quote?: boolean;
  callout?: { emoji: string; color?: string | null };
  column?: { index: number };
  // Célula de tabela: cada célula é um bloco; linha e coluna começam em 0.
  // `rowspan` e `colspan` só aparecem em células mescladas (maiores que 1).
  // `width` (px) e `height` (px) são o tamanho da coluna e da linha, gravados em cada célula delas.
  table?: { row: number; col: number; rowspan?: number; colspan?: number; width?: number; height?: number };
  // Blocos sem texto editável: imagem com legenda, botão, link para arquivo, lembrete e equação.
  atom?: { type: AtomType; attrs: Record<string, string | number | null> };
};

export type AtomType = "figure" | "button" | "docLink" | "reminder" | "math" | "embed";

export type Doc = { blocks: TextBlock[] };

export type Position = { block: number; offset: number };
export type Selection = { anchor: Position; focus: Position };

// `coalesce`: a última operação foi digitação; a próxima digitação continua o mesmo passo de desfazer.
export type EditorState = { doc: Doc; selection: Selection; undo: Doc[]; redo: Doc[]; coalesce?: boolean };

// Texto de um bloco, sem marcas.
export function blockText(block: TextBlock): string {
  return block.runs.map((run) => run.text).join("");
}

export function emptyDoc(): Doc {
  return { blocks: [{ kind: "paragraph", runs: [] }] };
}

export function createState(doc: Doc = emptyDoc()): EditorState {
  const start = { block: 0, offset: 0 };
  return { doc, selection: { anchor: start, focus: start }, undo: [], redo: [] };
}

export function isCollapsed(selection: Selection): boolean {
  return selection.anchor.block === selection.focus.block && selection.anchor.offset === selection.focus.offset;
}

// Ordena as duas pontas da seleção (início antes do fim).
export function orderedRange(selection: Selection): { start: Position; end: Position } {
  const a = selection.anchor;
  const f = selection.focus;
  const before = a.block < f.block || (a.block === f.block && a.offset <= f.offset);
  return before ? { start: a, end: f } : { start: f, end: a };
}

export function sameMarks(a: Mark[], b: Mark[]): boolean {
  const key = (marks: Mark[]) => marks.map((mark) => JSON.stringify(mark)).sort().join("|");
  return key(a) === key(b);
}

// Junta trechos vizinhos com as mesmas marcas e remove trechos vazios.
export function normalizeRuns(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const last = out[out.length - 1];
    if (last && sameMarks(last.marks, run.marks)) last.text += run.text;
    else out.push({ text: run.text, marks: [...run.marks] });
  }
  return out;
}

// Trecho [from, to) de um bloco, preservando as marcas de cada trecho.
export function sliceRuns(runs: Run[], from: number, to: number): Run[] {
  const out: Run[] = [];
  let cursor = 0;
  for (const run of runs) {
    const start = cursor;
    const end = cursor + run.text.length;
    cursor = end;
    const a = Math.max(from, start);
    const b = Math.min(to, end);
    if (a < b) out.push({ text: run.text.slice(a - start, b - start), marks: run.marks });
  }
  return out;
}

// Número de cada item numerado de uma sequência de blocos, considerando o recuo (subitens).
// Um bloco que não é item de lista zera a contagem; um item mais raso zera os subitens.
export function listNumbers(blocks: TextBlock[]): number[] {
  const counts: number[] = [];
  return blocks.map((block) => {
    if (!block.list) {
      counts.length = 0;
      return 0;
    }
    const level = block.indent ?? 0;
    counts.length = Math.min(counts.length, level + 1);
    if (block.list.type !== "ordered") return 0;
    counts[level] = (counts[level] ?? 0) + 1;
    return counts[level];
  });
}
