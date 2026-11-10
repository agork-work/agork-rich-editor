import { describe, expect, it } from "vitest";
import { parseDocument, serializeDocument } from "../src/document";
import { createState, type EditorState } from "../src/model";
import { insertBlocks, setSelection } from "../src/operations";
import { looksLikeMarkdown } from "../src/editor";

const at = (state: EditorState, block: number, offset: number) =>
  setSelection(state, { anchor: { block, offset }, focus: { block, offset } });

describe("rich-editor: colar com formato", () => {
  it("reconhece texto com sintaxe de Markdown e não reconhece texto comum", () => {
    expect(looksLikeMarkdown("**negrito**")).toBe(true);
    expect(looksLikeMarkdown("# Título")).toBe(true);
    expect(looksLikeMarkdown("- item")).toBe(true);
    expect(looksLikeMarkdown("uma frase simples")).toBe(false);
  });

  it("colar negrito mantém o negrito, em vez de mostrar os asteriscos", () => {
    let state = at(createState(parseDocument("antes depois")), 0, 6);
    state = insertBlocks(state, parseDocument("**forte**").blocks);
    expect(serializeDocument(state.doc)).toBe("antes **forte**depois");
  });

  it("colar uma lista com dois itens no meio de um parágrafo quebra o parágrafo", () => {
    let state = at(createState(parseDocument("início fim")), 0, 6);
    state = insertBlocks(state, parseDocument("- um\n- dois").blocks);
    expect(serializeDocument(state.doc)).toBe("início\n\n- um\n- dois fim");
  });

  it("colar um título num parágrafo vazio vira título", () => {
    let state = at(createState(), 0, 0);
    state = insertBlocks(state, parseDocument("## Sub").blocks);
    expect(serializeDocument(state.doc)).toBe("## Sub");
  });
});
