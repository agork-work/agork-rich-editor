// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderDoc } from "../src/dom";
import { parseDocument, serializeDocument } from "../src/document";
import { createState, type EditorState } from "../src/model";
import { insertAtomAfterCaret, setSelection } from "../src/operations";

const figure = { type: "figure" as const, attrs: { src: "a.png", alt: "", caption: "Foto" } };

function at(state: EditorState, block: number): EditorState {
  return setSelection(state, { anchor: { block, offset: 0 }, focus: { block, offset: 0 } });
}

describe("rich-editor: imagens dentro de tabelas", () => {
  it("imagem na célula vazia vira o conteúdo da célula", () => {
    const text = "| A | B |\n| --- | --- |\n|  | 2 |";
    const state = at(createState(parseDocument(text)), 2);
    const next = insertAtomAfterCaret(state, figure);
    const md = serializeDocument(next.doc);
    expect(md).toContain("<table>");
    expect(md).toContain('<td><figure class="markdown-figure"><img src="a.png" alt=""><figcaption>Foto</figcaption></figure></td>');
  });

  it("imagem numa célula com texto vai para uma linha nova abaixo, na mesma coluna", () => {
    const text = "| A | B |\n| --- | --- |\n| 1 | 2 |";
    const state = at(createState(parseDocument(text)), 2);
    const next = insertAtomAfterCaret(state, figure);
    const blocks = next.doc.blocks;
    const target = blocks.find((b) => b.atom && b.table);
    expect(target?.table).toEqual({ row: 2, col: 0 });
    expect(next.selection.focus.block).toBe(blocks.indexOf(target!));
  });

  it("tabela com imagem vai e volta em HTML", () => {
    const text = "| A | B |\n| --- | --- |\n|  | 2 |";
    const md = serializeDocument(insertAtomAfterCaret(at(createState(parseDocument(text)), 2), figure).doc);
    const back = serializeDocument(parseDocument(md));
    expect(back).toBe(md);
  });

  it("o DOM põe a figura dentro da célula, com data-block", () => {
    const text = "| A | B |\n| --- | --- |\n|  | 2 |";
    const state = insertAtomAfterCaret(at(createState(parseDocument(text)), 2), figure);
    const root = document.createElement("div");
    renderDoc(root, state.doc);
    const cell = root.querySelector("td figure[data-block]");
    expect(cell).not.toBeNull();
  });
});
