import { describe, expect, it } from "vitest";
import { parseDocument, serializeDocument } from "../src/document";
import { createState, listNumbers } from "../src/model";
import { indentListItem, insertText, setSelection } from "../src/operations";

describe("rich-editor: subitens de lista", () => {
  it("lista com marcadores aninhada vai e volta", () => {
    const md = "- um\n  - dois\n- três";
    expect(serializeDocument(parseDocument(md))).toBe(md);
  });

  it("lista numerada aninhada vai e volta e numera por nível", () => {
    const md = "1. um\n  1. dois\n  2. tres\n2. quatro";
    expect(serializeDocument(parseDocument(md))).toBe(md);
    const blocks = parseDocument(md).blocks;
    expect(listNumbers(blocks)).toEqual([1, 1, 2, 2]);
  });

  it("Tab sobe o item para subitem e Shift+Tab volta", () => {
    let state = createState(parseDocument("- um\n- dois"));
    state = setSelection(state, { anchor: { block: 1, offset: 0 }, focus: { block: 1, offset: 0 } });
    state = indentListItem(state, false)!;
    expect(serializeDocument(state.doc)).toBe("- um\n  - dois");
    state = indentListItem(state, true)!;
    expect(serializeDocument(state.doc)).toBe("- um\n- dois");
  });

  it("Tab fora de lista não faz nada", () => {
    const state = insertText(createState(), "texto");
    expect(indentListItem(state, false)).toBeNull();
  });
});
