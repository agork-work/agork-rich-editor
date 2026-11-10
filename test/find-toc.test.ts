import { describe, expect, it } from "vitest";
import { createState, type EditorState } from "../src/model";
import { findInDoc, insertText, removeBlock, replaceMatch, setSelection, splitBlock } from "../src/operations";
import { parseDocument, serializeDocument } from "../src/document";

const fromMarkdown = (markdown: string): EditorState => createState(parseDocument(markdown));

describe("rich-editor: localizar, índice e remoção", () => {
  it("encontra ocorrências em vários blocos", () => {
    const state = fromMarkdown("Gato e gato\n\nGATO");
    expect(findInDoc(state, "gato")).toHaveLength(3);
    expect(findInDoc(state, "gato", true)).toHaveLength(1);
  });

  it("substitui uma ocorrência e preserva o resto", () => {
    let state = fromMarkdown("um gato e outro gato");
    const [first] = findInDoc(state, "gato");
    state = replaceMatch(state, first, "cão");
    expect(serializeDocument(state.doc)).toBe("um cão e outro gato");
  });

  it("substitui dentro de texto em negrito sem perder o negrito", () => {
    let state = fromMarkdown("**gato** aqui");
    const [first] = findInDoc(state, "gato");
    state = replaceMatch(state, first, "cão");
    expect(serializeDocument(state.doc)).toBe("**cão** aqui");
  });

  it("[[TOC]] é um bloco de índice e volta igual", () => {
    const state = fromMarkdown("[[TOC]]\n\n# Título");
    expect(state.doc.blocks[0].kind).toBe("toc");
    expect(serializeDocument(state.doc)).toBe("[[TOC]]\n\n# Título");
  });

  it("remove um bloco e posiciona o cursor no vizinho", () => {
    let state = fromMarkdown("um\n\ndois\n\ntrês");
    state = removeBlock(state, 1);
    expect(serializeDocument(state.doc)).toBe("um\n\ntrês");
    expect(state.selection.anchor.block).toBe(1);
  });

  it("remover o único bloco deixa um documento vazio", () => {
    const state = removeBlock(fromMarkdown("só"), 0);
    expect(serializeDocument(state.doc)).toBe("");
  });

  it("digitar depois de substituir continua na posição certa", () => {
    let state = fromMarkdown("ab");
    state = setSelection(state, { anchor: { block: 0, offset: 1 }, focus: { block: 0, offset: 1 } });
    state = splitBlock(state);
    state = insertText(state, "c");
    expect(serializeDocument(state.doc)).toBe("a\n\ncb");
  });
});
