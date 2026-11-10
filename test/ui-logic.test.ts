import { describe, expect, it } from "vitest";
import { blockText, createState } from "../src/model";
import { deleteInBlock, insertText, patchBlocks, slashQuery, insertBlockAfterCaret } from "../src/operations";
import { serializeDocument } from "../src/document";

describe("rich-editor: lógica da interface", () => {
  it("transforma o bloco em título e volta a parágrafo", () => {
    let state = insertText(createState(), "Título");
    state = patchBlocks(state, { kind: "heading", level: 2 });
    expect(serializeDocument(state.doc)).toBe("## Título");
    state = patchBlocks(state, { kind: "paragraph", level: undefined });
    expect(serializeDocument(state.doc)).toBe("Título");
  });

  it("aplica lista e citação na seleção e remove depois", () => {
    let state = insertText(createState(), "um");
    state = patchBlocks(state, { list: { type: "bullet" } });
    expect(serializeDocument(state.doc)).toBe("- um");
    state = patchBlocks(state, { list: undefined });
    expect(serializeDocument(state.doc)).toBe("um");
    state = patchBlocks(state, { quote: true });
    expect(serializeDocument(state.doc)).toBe("> um");
  });

  it("alinhamento centralizado aparece no Markdown", () => {
    let state = insertText(createState(), "x");
    state = patchBlocks(state, { align: "center" });
    expect(serializeDocument(state.doc)).toBe('<p style="text-align: center">x</p>');
  });

  it("detecta o comando / antes do cursor", () => {
    let state = insertText(createState(), "texto /tit");
    expect(slashQuery(state)).toEqual({ query: "tit", from: 6, to: 10 });
    state = insertText(createState(), "sem comando");
    expect(slashQuery(state)).toBeNull();
  });

  it("remove o /termo e insere um divisor depois do bloco", () => {
    let state = insertText(createState(), "x /div");
    const found = slashQuery(state)!;
    state = deleteInBlock(state, found.from, found.to);
    expect(blockText(state.doc.blocks[0])).toBe("x ");
    state = insertBlockAfterCaret(state, { kind: "divider", runs: [] }, 0);
    expect(serializeDocument(state.doc)).toBe("x \n\n---");
  });
});
