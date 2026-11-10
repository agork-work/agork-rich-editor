// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderDoc } from "../src/dom";
import { parseDocument, serializeDocument } from "../src/document";
import { blockText, createState, type EditorState } from "../src/model";
import { insertAtomAfterCaret, insertText, mergeCellWith, mergeRectAt, setSelection, splitCellAtCursor } from "../src/operations";
import { cellsInRect, deleteColumn, deleteRow, insertRowAfter, tableBounds, tableSize } from "../src/table";

const md = (state: EditorState) => serializeDocument(state.doc);

// Tabela 2x2 com A B / 1 2, cursor na célula indicada.
function sample(row = 0, col = 0): EditorState {
  const text = "| A | B |\n| --- | --- |\n| 1 | 2 |";
  return setSelection(createState(parseDocument(text)), cursorAt(parseDocument(text).blocks, row, col));
}

function cursorAt(blocks: EditorState["doc"]["blocks"], row: number, col: number) {
  const index = blocks.findIndex((block) => block.table?.row === row && block.table?.col === col);
  return { anchor: { block: index, offset: 0 }, focus: { block: index, offset: 0 } };
}

describe("rich-editor: células mescladas", () => {
  it("tabela com célula mesclada vai e volta em HTML", () => {
    const source = '<table>\n<tr><th colspan="2">Título</th></tr>\n<tr><td>a</td><td>b</td></tr>\n</table>';
    expect(serializeDocument(parseDocument(source))).toBe(source);
  });

  it("mesclar com a célula à direita junta o texto e grava colspan", () => {
    const state = mergeCellWith(sample(0, 0), "right");
    expect(md(state)).toBe('<table>\n<tr><th colspan="2">A B</th></tr>\n<tr><td>1</td><td>2</td></tr>\n</table>');
    expect(state.selection.focus.block).toBe(0);
  });

  it("mesclar com a célula abaixo grava rowspan e pula a posição coberta", () => {
    const state = mergeCellWith(sample(0, 0), "down");
    expect(md(state)).toBe('<table>\n<tr><th rowspan="2">A 1</th><th>B</th></tr>\n<tr><td>2</td></tr>\n</table>');
  });

  it("separar devolve a célula 1x1 e a posição vira vazia", () => {
    const merged = mergeCellWith(sample(0, 0), "right");
    const state = splitCellAtCursor(merged);
    expect(md(state)).toBe("| A B |  |\n| --- | --- |\n| 1 | 2 |");
  });

  it("separar sem mesclagem não muda o documento", () => {
    const state = sample(0, 0);
    expect(splitCellAtCursor(state)).toBe(state);
  });

  it("digitar numa célula mesclada mexe só nela", () => {
    const merged = mergeCellWith(sample(0, 0), "right");
    const atEnd = setSelection(merged, { anchor: { block: 0, offset: 3 }, focus: { block: 0, offset: 3 } });
    const typed = insertText(atEnd, "!");
    expect(blockText(typed.doc.blocks[0])).toBe("A B!");
  });

  it("inserir linha abaixo da primeira estende a célula mesclada na vertical", () => {
    const blocks = mergeCellWith(sample(0, 0), "down").doc.blocks;
    const bounds = tableBounds(blocks, 0)!;
    const grown = insertRowAfter(blocks, bounds, 0);
    expect(tableSize(grown, tableBounds(grown, 0)!)).toEqual({ rows: 3, cols: 2 });
  });

  it("remover a linha de uma célula mesclada encolhe a mesclagem", () => {
    const blocks = mergeCellWith(sample(0, 0), "down").doc.blocks;
    const cut = deleteRow(blocks, tableBounds(blocks, 0)!, 0);
    expect(serializeDocument({ blocks: cut })).toBe("| A 1 | 2 |\n| --- | --- |");
  });

  it("remover coluna que não toca a mesclagem preserva o colspan", () => {
    const blocks = mergeCellWith(sample(1, 0), "right").doc.blocks;
    const cut = deleteColumn(blocks, tableBounds(blocks, 0)!, 1);
    expect(tableSize(cut, tableBounds(cut, 0)!)).toEqual({ rows: 2, cols: 1 });
  });

  it("renderiza colspan e rowspan no DOM e uma linha por posição", () => {
    const root = document.createElement("div");
    renderDoc(root, mergeCellWith(sample(0, 0), "down").doc);
    const trs = root.querySelectorAll("tr");
    expect(trs).toHaveLength(2);
    expect(root.querySelector("th[rowspan='2']")?.textContent).toBe("A 1");
    expect(trs[1].children).toHaveLength(1);
  });

  it("mesclar sem vizinha não muda o estado", () => {
    const state = sample(1, 1);
    expect(mergeCellWith(state, "right")).toBe(state);
  });
});

import { moveToCell } from "../src/operations";

describe("rich-editor: Tab na última célula", () => {
  it("cria uma linha nova e vai para a primeira célula dela", () => {
    const state = sample(1, 1);
    const next = moveToCell(state, false)!;
    expect(md(next)).toBe("| A | B |\n| --- | --- |\n| 1 | 2 |\n|  |  |");
    expect(next.selection.focus.block).toBe(next.doc.blocks.findIndex((block) => block.table?.row === 2 && block.table?.col === 0));
  });
});

import { cellGeometry, tableBounds as boundsOf, tableSize as sizeOf } from "../src/table";

describe("rich-editor: geometria da grade para as alças", () => {
  it("cabeçalho mesclado cobre duas colunas e a grade continua com 2", () => {
    const blocks = parseDocument('<table>\n<tr><th colspan="2">T</th></tr>\n<tr><td>a</td><td>b</td></tr>\n</table>').blocks;
    const bounds = boundsOf(blocks, 0)!;
    expect(sizeOf(blocks, bounds)).toEqual({ rows: 2, cols: 2 });
    expect(cellGeometry(blocks, bounds)[0]).toMatchObject({ index: 0, row: 0, col: 0, colSpan: 2 });
  });
});

describe("rich-editor: seleção de células para mesclar", () => {
  it("mergeRectAt junta o retângulo arrastado e fecha mesclagens que cruzam a borda", () => {
    const merged = mergeCellWith(sample(0, 0), "right");
    const state = mergeRectAt(sample(1, 0), { r0: 0, c0: 1, r1: 1, c1: 1 });
    expect(md(state)).toBe('<table>\n<tr><th>A</th><th rowspan="2">B 2</th></tr>\n<tr><td>1</td></tr>\n</table>');
    expect(md(merged)).toContain('colspan="2"');
  });

  it("mergeRectAt de um retângulo 2x2 gera rowspan e colspan", () => {
    const text = "| A | B |\n| --- | --- |\n| 1 | 2 |";
    const start = createState(parseDocument(text));
    const state = mergeRectAt(start, { r0: 0, c0: 0, r1: 1, c1: 1 });
    expect(md(state)).toMatch(/<th (colspan="2" rowspan="2"|rowspan="2" colspan="2")>A B 1 2<\/th>/);
  });

  it("cellsInRect conta as células de origem dentro do retângulo fechado", () => {
    const blocks = sample(0, 0).doc.blocks;
    const bounds = tableBounds(blocks, 0)!;
    expect(cellsInRect(blocks, bounds, { r0: 0, c0: 0, r1: 1, c1: 1 })).toBe(4);
    expect(cellsInRect(blocks, bounds, { r0: 0, c0: 0, r1: 0, c1: 0 })).toBe(1);
  });
});

describe("rich-editor: mesclar com imagens não perde conteúdo", () => {
  it("recusa juntar imagem com célula de texto", () => {
    // Tabela 2x2 com A na célula (0,0) e a imagem inserida na célula vazia (1,0).
    const text = "| A | B |\n| --- | --- |\n|  | 2 |";
    const base = setSelection(createState(parseDocument(text)), { anchor: { block: 0, offset: 0 }, focus: { block: 0, offset: 0 } });
    const withImage = insertAtomAfterCaret(setSelection(base, { anchor: { block: 2, offset: 0 }, focus: { block: 2, offset: 0 } }), { type: "figure", attrs: { src: "a.png", alt: "", caption: "Foto" } });
    const state = mergeRectAt(withImage, { r0: 0, c0: 0, r1: 1, c1: 0 });
    expect(state).toBe(withImage);
  });

  it("junta imagem com célula vazia e mantém a imagem", () => {
    // Célula (0,0) vazia, imagem em (1,0): a mesclagem vertical mantém a imagem.
    const text = "|  | B |\n| --- | --- |\n|  | 2 |";
    const base = setSelection(createState(parseDocument(text)), { anchor: { block: 2, offset: 0 }, focus: { block: 2, offset: 0 } });
    const withImage = insertAtomAfterCaret(base, { type: "figure", attrs: { src: "a.png", alt: "", caption: "Foto" } });
    const merged = mergeRectAt(withImage, { r0: 0, c0: 0, r1: 1, c1: 0 });
    expect(merged.doc.blocks.find((b) => b.atom)?.table?.rowspan).toBe(2);
  });
});
