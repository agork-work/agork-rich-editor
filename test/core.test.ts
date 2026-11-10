import { describe, expect, it } from "vitest";
import { blockText, createState, emptyDoc, type EditorState, type Selection } from "../src/model";
import { deleteBackward, deleteForward, insertText, redo, setBlockKind, setSelection, splitBlock, toggleMark, undo } from "../src/operations";

const at = (block: number, offset: number): Selection => ({ anchor: { block, offset }, focus: { block, offset } });
const range = (block: number, from: number, toBlock: number, to: number): Selection => ({
  anchor: { block, offset: from },
  focus: { block: toBlock, offset: to },
});

function textOf(state: EditorState): string[] {
  return state.doc.blocks.map(blockText);
}

describe("rich-editor: núcleo", () => {
  it("digita texto na posição do cursor", () => {
    let state = createState();
    state = insertText(state, "olá");
    state = insertText(state, " mundo");
    expect(textOf(state)).toEqual(["olá mundo"]);
    expect(state.selection.anchor).toEqual({ block: 0, offset: 9 });
  });

  it("divide o bloco ao pressionar Enter", () => {
    let state = createState();
    state = insertText(state, "primeiro segundo");
    state = setSelection(state, at(0, 9));
    state = splitBlock(state);
    expect(textOf(state)).toEqual(["primeiro ", "segundo"]);
    expect(state.selection.anchor).toEqual({ block: 1, offset: 0 });
  });

  it("apaga para trás e junta blocos no início", () => {
    let state = createState();
    state = insertText(state, "um");
    state = splitBlock(state);
    state = insertText(state, "dois");
    state = setSelection(state, at(1, 0));
    state = deleteBackward(state);
    expect(textOf(state)).toEqual(["um" + "dois"]);
    expect(state.selection.anchor).toEqual({ block: 0, offset: 2 });
  });

  it("apaga para frente e junta com o bloco seguinte no fim", () => {
    let state = createState();
    state = insertText(state, "ab");
    state = splitBlock(state);
    state = insertText(state, "cd");
    state = setSelection(state, at(0, 2));
    state = deleteForward(state);
    expect(textOf(state)).toEqual(["abcd"]);
  });

  it("apaga uma seleção que atravessa blocos", () => {
    let state = createState();
    state = insertText(state, "alfa");
    state = splitBlock(state);
    state = insertText(state, "beta");
    state = setSelection(state, range(0, 2, 1, 2));
    state = deleteBackward(state);
    expect(textOf(state)).toEqual(["alta"]);
  });

  it("aplica negrito na seleção e mantém o texto", () => {
    let state = createState();
    state = insertText(state, "um dois tres");
    state = setSelection(state, range(0, 3, 0, 7));
    state = toggleMark(state, { type: "bold" });
    expect(state.doc.blocks[0].runs).toEqual([
      { text: "um ", marks: [] },
      { text: "dois", marks: [{ type: "bold" }] },
      { text: " tres", marks: [] },
    ]);
  });

  it("remove o negrito quando a faixa inteira já é negrito", () => {
    let state = createState();
    state = insertText(state, "abc");
    state = setSelection(state, range(0, 0, 0, 3));
    state = toggleMark(state, { type: "bold" });
    state = toggleMark(state, { type: "bold" });
    expect(state.doc.blocks[0].runs).toEqual([{ text: "abc", marks: [] }]);
  });

  it("digitação herda a marca do caractere anterior", () => {
    let state = createState();
    state = insertText(state, "x");
    state = setSelection(state, range(0, 0, 0, 1));
    state = toggleMark(state, { type: "italic" });
    state = setSelection(state, at(0, 1));
    state = insertText(state, "y");
    expect(state.doc.blocks[0].runs).toEqual([{ text: "xy", marks: [{ type: "italic" }] }]);
  });

  it("muda o bloco para título e volta a parágrafo", () => {
    let state = createState();
    state = insertText(state, "Título");
    state = setBlockKind(state, "heading", 2);
    expect(state.doc.blocks[0]).toMatchObject({ kind: "heading", level: 2 });
    state = setBlockKind(state, "paragraph");
    expect(state.doc.blocks[0].kind).toBe("paragraph");
    expect(textOf(state)).toEqual(["Título"]);
  });

  it("digitação seguida desfaz de uma vez", () => {
    let state = createState();
    state = insertText(state, "a");
    state = insertText(state, "b");
    state = insertText(state, "c");
    state = undo(state);
    expect(textOf(state)).toEqual([""]);
  });

  it("desfaz e refaz a digitação", () => {
    let state = createState();
    state = insertText(state, "a");
    state = insertText(state, "b");
    state = undo(state);
    expect(textOf(state)).toEqual([""]);
    state = redo(state);
    expect(textOf(state)).toEqual(["ab"]);
  });

  it("documento vazio começa com um parágrafo vazio", () => {
    expect(emptyDoc().blocks).toEqual([{ kind: "paragraph", runs: [] }]);
  });
});
