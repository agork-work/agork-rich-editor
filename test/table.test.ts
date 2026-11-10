// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { blockText, createState, type EditorState } from "../src/model";
import { addTableColumn, addTableRow, insertTable, removeTableColumn, removeTableRow, insertText, setSelection } from "../src/operations";
import { parseDocument, serializeDocument } from "../src/document";

const md = (state: EditorState) => serializeDocument(state.doc);
const cellAt = (state: EditorState, row: number, col: number) =>
  state.doc.blocks.find((block) => block.table?.row === row && block.table?.col === col);

// Tabela 2x2 com texto em cada célula, cursor na célula (0,0).
function sample(): EditorState {
  let state = insertTable(createState(), 2, 2);
  const cells: Array<[number, number, string]> = [[0, 0, "A"], [0, 1, "B"], [1, 0, "1"], [1, 1, "2"]];
  for (const [row, col, text] of cells) {
    const index = state.doc.blocks.findIndex((block) => block.table?.row === row && block.table?.col === col);
    state = setSelection(state, { anchor: { block: index, offset: 0 }, focus: { block: index, offset: 0 } });
    state = insertText(state, text);
  }
  const first = state.doc.blocks.findIndex((block) => block.table?.row === 0 && block.table?.col === 0);
  return setSelection(state, { anchor: { block: first, offset: 0 }, focus: { block: first, offset: 0 } });
}

describe("rich-editor: tabelas", () => {
  it("tabela simples vai e volta em Markdown", () => {
    const text = "| A | B |\n| --- | --- |\n| 1 | 2 |";
    expect(md(createState(parseDocument(text)))).toBe(text);
  });

  it("inserir tabela cria células e posiciona o cursor na primeira", () => {
    const state = insertTable(createState(), 2, 3);
    expect(state.doc.blocks.filter((block) => block.table)).toHaveLength(6);
    expect(state.selection.anchor.block).toBe(0);
  });

  it("digitar numa célula mexe só nessa célula", () => {
    const state = sample();
    expect(blockText(cellAt(state, 1, 1)!)).toBe("2");
    expect(md(state)).toBe("| A | B |\n| --- | --- |\n| 1 | 2 |");
  });

  it("adiciona linha abaixo da linha atual", () => {
    let state = addTableRow(sample());
    expect(md(state)).toBe("| A | B |\n| --- | --- |\n|  |  |\n| 1 | 2 |");
  });

  it("adiciona coluna à direita da célula atual", () => {
    const state = addTableColumn(sample());
    expect(md(state)).toBe("| A |  | B |\n| --- | --- | --- |\n| 1 |  | 2 |");
  });

  it("remove a linha e a coluna da célula atual", () => {
    let state = removeTableRow(sample());
    expect(md(state)).toBe("| 1 | 2 |\n| --- | --- |");
    state = removeTableColumn(sample());
    expect(md(state)).toBe("| B |\n| --- |\n| 2 |");
  });

  it("pipe dentro da célula é escapado e volta", () => {
    const text = "| a \\| b | c |\n| --- | --- |\n| 1 | 2 |";
    expect(md(createState(parseDocument(text)))).toBe(text);
  });

  it("negrito dentro de célula sobrevive à ida e volta", () => {
    const text = "| **forte** | x |\n| --- | --- |\n| 1 | 2 |";
    expect(md(createState(parseDocument(text)))).toBe(text);
  });
});

import { renderDoc } from "../src/dom";

describe("rich-editor: tabela no DOM", () => {
  it("renderiza células como <th> e <td> com data-block", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    renderDoc(root, parseDocument("| A | B |\n| --- | --- |\n| 1 | 2 |"));
    expect(root.querySelectorAll("th")).toHaveLength(2);
    expect(root.querySelectorAll("td")).toHaveLength(2);
    expect(root.querySelector("td[data-block='2']")?.textContent).toBe("1");
    root.remove();
  });
});

import { insertColumnBefore, insertRowBefore, tableBounds } from "../src/table";

describe("rich-editor: inserir antes", () => {
  it("insere linha antes da primeira e de uma linha do meio", () => {
    const blocks = parseDocument("| A | B |\n| --- | --- |\n| 1 | 2 |").blocks;
    const top = insertRowBefore(blocks, tableBounds(blocks, 0)!, 0);
    expect(serializeDocument({ blocks: top })).toBe("|  |  |\n| --- | --- |\n| A | B |\n| 1 | 2 |");
    const middle = insertRowBefore(blocks, tableBounds(blocks, 0)!, 1);
    expect(serializeDocument({ blocks: middle })).toBe("| A | B |\n| --- | --- |\n|  |  |\n| 1 | 2 |");
  });

  it("insere coluna antes da primeira", () => {
    const blocks = parseDocument("| A | B |\n| --- | --- |\n| 1 | 2 |").blocks;
    const out = insertColumnBefore(blocks, tableBounds(blocks, 0)!, 0);
    expect(serializeDocument({ blocks: out })).toBe("|  | A | B |\n| --- | --- | --- |\n|  | 1 | 2 |");
  });
});

import { moveToCell, tableInsert, tableRemove } from "../src/operations";

describe("rich-editor: alças e Tab", () => {
  it("tableInsert adiciona coluna antes do índice", () => {
    const state = setSelection(createState(parseDocument("| A | B |\n| --- | --- |\n| 1 | 2 |")), { anchor: { block: 0, offset: 0 }, focus: { block: 0, offset: 0 } });
    expect(serializeDocument(tableInsert(state, "column", 0, true).doc)).toBe("|  | A | B |\n| --- | --- | --- |\n|  | 1 | 2 |");
  });

  it("tableRemove remove a coluna pelo índice", () => {
    const state = setSelection(createState(parseDocument("| A | B |\n| --- | --- |\n| 1 | 2 |")), { anchor: { block: 0, offset: 0 }, focus: { block: 0, offset: 0 } });
    expect(serializeDocument(tableRemove(state, "column", 0).doc)).toBe("| B |\n| --- |\n| 2 |");
  });

  it("Tab avança para a próxima célula e fica fora da tabela quando não há mais", () => {
    const state = setSelection(createState(parseDocument("| A | B |\n| --- | --- |\n| 1 | 2 |\n\nFora")), { anchor: { block: 0, offset: 0 }, focus: { block: 0, offset: 0 } });
    const next = moveToCell(state, false)!;
    expect(next.selection.focus.block).toBe(1);
    expect(moveToCell(createState(parseDocument("texto")), false)).toBeNull();
  });
});
