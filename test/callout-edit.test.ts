import { describe, expect, it } from "vitest";
import { blockText, createState, type EditorState, type TextBlock } from "../src/model";
import { deleteBackward, setSelection, splitBlock } from "../src/operations";

const line = (text: string): TextBlock => ({ kind: "paragraph", runs: text ? [{ text, marks: [] }] : [], callout: { emoji: "💡" } });

function at(blocks: TextBlock[], block: number, offset: number): EditorState {
  const state = createState({ blocks });
  return setSelection(state, { anchor: { block, offset }, focus: { block, offset } });
}

describe("rich-editor: callout e teclas", () => {
  it("Backspace no início da segunda linha junta com a linha de cima, sem sair do callout", () => {
    const state = deleteBackward(at([line("um"), line("dois")], 1, 0));
    expect(state.doc.blocks).toHaveLength(1);
    expect(blockText(state.doc.blocks[0])).toBe("umdois");
    expect(state.doc.blocks[0].callout).toBeDefined();
  });

  it("Backspace no início da primeira linha tira a caixa do callout", () => {
    const state = deleteBackward(at([line("um"), line("dois")], 0, 0));
    expect(state.doc.blocks[0].callout).toBeUndefined();
    expect(blockText(state.doc.blocks[0])).toBe("um");
  });

  it("Enter numa linha vazia do callout sai da caixa", () => {
    const state = splitBlock(at([line("um"), line("")], 1, 0));
    expect(state.doc.blocks[1].callout).toBeUndefined();
    expect(state.doc.blocks[0].callout).toBeDefined();
  });

  it("Enter com texto continua no callout", () => {
    const state = splitBlock(at([line("um")], 0, 2));
    expect(state.doc.blocks).toHaveLength(2);
    expect(state.doc.blocks[1].callout).toBeDefined();
  });
});
