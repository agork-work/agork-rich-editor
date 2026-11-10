// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderDoc } from "../src/dom";
import { parseDocument, serializeDocument } from "../src/document";
import { createState, type EditorState } from "../src/model";
import { setSelection, setTableLineSize, undo } from "../src/operations";

const md = (state: EditorState) => serializeDocument(state.doc);

function sample(): EditorState {
  const text = "| A | B |\n| --- | --- |\n| 1 | 2 |";
  const state = createState(parseDocument(text));
  return setSelection(state, { anchor: { block: 0, offset: 0 }, focus: { block: 0, offset: 0 } });
}

describe("rich-editor: tamanho de linhas e colunas", () => {
  it("largura de coluna vira HTML com style e volta na leitura", () => {
    const state = setTableLineSize(sample(), "col", 0, 180);
    expect(md(state)).toBe('<table>\n<tr><th style="width:180px">A</th><th>B</th></tr>\n<tr><td style="width:180px">1</td><td>2</td></tr>\n</table>');
    const back = serializeDocument(parseDocument(md(state)));
    expect(back).toBe(md(state));
  });

  it("altura de linha grava height nas células da linha", () => {
    const state = setTableLineSize(sample(), "row", 1, 50);
    expect(md(state)).toContain('<td style="height:50px">1</td>');
    expect(parseDocument(md(state)).blocks.find((b) => b.table?.row === 1)?.table?.height).toBe(50);
  });

  it("null volta ao tamanho automático e a tabela volta para pipes", () => {
    const sized = setTableLineSize(sample(), "col", 1, 120);
    const reset = setTableLineSize(sized, "col", 1, null);
    expect(md(reset)).toBe("| A | B |\n| --- | --- |\n| 1 | 2 |");
  });

  it("arrastes com coalesce voltam juntos com um desfazer", () => {
    let state = setTableLineSize(sample(), "col", 0, 100, true);
    state = setTableLineSize(state, "col", 0, 120, false);
    state = setTableLineSize(state, "col", 0, 140, false);
    const back = undo(state);
    expect(md(back)).toBe("| A | B |\n| --- | --- |\n| 1 | 2 |");
  });

  it("com coluna redimensionada, a tabela tem layout fixo e a soma das colunas", () => {
    const root = document.createElement("div");
    renderDoc(root, setTableLineSize(sample(), "col", 0, 200).doc);
    const table = root.querySelector("table") as HTMLElement;
    expect(table.style.tableLayout).toBe("fixed");
    expect(table.style.width).toBe("320px");
  });

  it("o DOM aplica a largura na célula", () => {
    const root = document.createElement("div");
    renderDoc(root, setTableLineSize(sample(), "col", 0, 200).doc);
    expect((root.querySelector("th") as HTMLElement).style.width).toBe("200px");
  });
});
