import { describe, expect, it } from "vitest";
import { blockText, createState, type EditorState, type Selection } from "../src/model";
import { deleteBackward, insertText, setSelection, splitBlock } from "../src/operations";
import { parseDocument, serializeDocument } from "../src/document";

const at = (block: number, offset: number): Selection => ({ anchor: { block, offset }, focus: { block, offset } });
const stateFrom = (markdown: string, block: number, offset: number): EditorState =>
  setSelection({ ...createState(parseDocument(markdown)) }, at(block, offset));

describe("rich-editor: edição dentro de contêineres", () => {
  it("digita dentro de um item de lista sem mudar os outros", () => {
    let state = stateFrom("- um\n- dois", 1, 4);
    state = insertText(state, "!");
    expect(serializeDocument(state.doc)).toBe("- um\n- dois!");
  });

  it("Enter num item de lista cria novo item da mesma lista", () => {
    let state = stateFrom("- um", 0, 2);
    state = splitBlock(state);
    state = insertText(state, "dois");
    expect(serializeDocument(state.doc)).toBe("- um\n- dois");
  });

  it("Enter num item vazio sai da lista", () => {
    let state = stateFrom("- um\n- x", 1, 1);
    state = deleteBackward(state);
    state = splitBlock(state);
    expect(state.doc.blocks[1].list).toBeUndefined();
    expect(state.doc.blocks.length).toBe(2);
  });

  it("Backspace no início de um item tira o item da lista", () => {
    let state = stateFrom("- um\n- dois", 1, 0);
    state = deleteBackward(state);
    expect(state.doc.blocks[1].list).toBeUndefined();
    expect(blockText(state.doc.blocks[1])).toBe("dois");
  });

  it("Backspace no início de uma citação tira o bloco da citação", () => {
    let state = stateFrom("> citação", 0, 0);
    state = deleteBackward(state);
    expect(state.doc.blocks[0].quote).toBeUndefined();
  });
});
