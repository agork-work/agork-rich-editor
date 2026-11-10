import { describe, expect, it } from "vitest";
import { createState, type EditorState } from "../src/model";
import { applyMarkdownShortcut, deleteToLineStart, insertText, selectAll, setSelection } from "../src/operations";
import { serializeDocument } from "../src/document";

// Digita um texto e aplica o atalho depois de cada espaço, como o editor faz ao vivo.
function type(state: EditorState, text: string): EditorState {
  let out = state;
  for (const char of text) {
    out = insertText(out, char);
    if (char === " ") out = applyMarkdownShortcut(out);
  }
  return out;
}

describe("rich-editor: digitação", () => {
  it("'# ' no começo vira título 1", () => {
    expect(serializeDocument(type(createState(), "# Título").doc)).toBe("# Título");
  });

  it("'## ' vira título 2 e o prefixo some do texto", () => {
    const state = type(createState(), "## Sub");
    expect(state.doc.blocks[0]).toMatchObject({ kind: "heading", level: 2 });
    expect(serializeDocument(state.doc)).toBe("## Sub");
  });

  it("'- ' vira lista com marcadores", () => {
    expect(serializeDocument(type(createState(), "- item").doc)).toBe("- item");
  });

  it("'1. ' vira lista numerada", () => {
    expect(serializeDocument(type(createState(), "1. item").doc)).toBe("1. item");
  });

  it("'> ' vira citação", () => {
    expect(serializeDocument(type(createState(), "> citação").doc)).toBe("> citação");
  });

  it("'- [ ] ' vira tarefa", () => {
    expect(serializeDocument(type(createState(), "- [ ] tarefa").doc)).toBe("- [ ] tarefa");
  });

  it("'#' no meio de uma frase não vira título", () => {
    expect(serializeDocument(type(createState(), "custo # alto").doc)).toBe("custo # alto");
  });

  it("Cmd+A seleciona o documento inteiro", () => {
    const state = selectAll(type(createState(), "um"));
    expect(state.selection.anchor).toEqual({ block: 0, offset: 0 });
    expect(state.selection.focus).toEqual({ block: 0, offset: 2 });
  });

  it("Cmd+Backspace apaga do início do bloco até o cursor", () => {
    let state = type(createState(), "primeiro segundo");
    state = setSelection(state, { anchor: { block: 0, offset: 8 }, focus: { block: 0, offset: 8 } });
    state = deleteToLineStart(state);
    expect(serializeDocument(state.doc)).toBe(" segundo");
  });
});
