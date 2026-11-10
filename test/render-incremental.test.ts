// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderDoc } from "../src/dom";
import { parseDocument } from "../src/document";
import { createState, type Doc, type TextBlock } from "../src/model";
import { insertText, setSelection } from "../src/operations";

// Redesenho incremental: só o bloco alterado é recriado; os outros continuam os mesmos elementos.
describe("rich-editor: redesenho incremental", () => {
  it("mantém os elementos dos blocos que não mudaram", () => {
    const root = document.createElement("div");
    const doc: Doc = parseDocument(Array.from({ length: 50 }, (_, i) => `linha ${i}`).join("\n\n"));
    renderDoc(root, doc);
    const before = Array.from(root.children);

    const changed = insertText(setSelection(createState(doc), { anchor: { block: 7, offset: 0 }, focus: { block: 7, offset: 0 } }), "X").doc;
    renderDoc(root, changed);
    const after = Array.from(root.children);

    expect(after).toHaveLength(50);
    expect(after[7]).not.toBe(before[7]);
    expect(after[7].textContent).toBe("Xlinha 7");
    expect(after[8]).toBe(before[8]);
    expect(after[49]).toBe(before[49]);
  });

  it("atualiza a numeração de listas quando um item muda", () => {
    const root = document.createElement("div");
    const doc: Doc = parseDocument("1. um\n2. dois\n3. três");
    renderDoc(root, doc);
    const blocks: TextBlock[] = doc.blocks.map((block, index) => (index === 0 ? { ...block, runs: [{ text: "um!", marks: [] }] } : block));
    renderDoc(root, { blocks });
    expect(Array.from(root.querySelectorAll("[data-list]")).map((el) => el.getAttribute("data-number"))).toEqual(["1", "2", "3"]);
  });
});
