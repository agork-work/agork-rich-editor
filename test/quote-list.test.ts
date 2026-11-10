// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderDoc } from "../src/dom";
import { parseDocument, serializeDocument } from "../src/document";
import { createState } from "../src/model";
import { applyMarkdownShortcut, insertText, setSelection, splitBlock } from "../src/operations";

describe("rich-editor: listas dentro de citações e callouts", () => {
  it("ida e volta de lista dentro de citação", () => {
    const source = "> - um\n>   - dois\n> - três";
    expect(serializeDocument(parseDocument(source))).toBe(source);
  });

  it("ida e volta de lista numerada dentro de citação com texto antes", () => {
    const source = "> Intro\n>\n> 1. um\n> 2. dois";
    expect(serializeDocument(parseDocument(source))).toBe(source);
  });

  it("ida e volta de lista de tarefas dentro de callout", () => {
    const source = '<div class="markdown-callout" data-emoji="💡">\n\n- [ ] a\n- [x] b\n\n</div>';
    expect(serializeDocument(parseDocument(source))).toBe(source);
  });

  it("digitar \"- \" numa citação cria item de lista dentro dela", () => {
    let state = createState(parseDocument("> x"));
    state = setSelection(state, { anchor: { block: 0, offset: 0 }, focus: { block: 0, offset: 0 } });
    state = insertText(state, "- ");
    state = applyMarkdownShortcut(state);
    expect(state.doc.blocks[0].list?.type).toBe("bullet");
    expect(state.doc.blocks[0].quote).toBe(true);
    expect(serializeDocument(state.doc)).toBe("> - x");
  });

  it("Enter num item vazio dentro da citação sai só da lista", () => {
    let state = createState(parseDocument("> - um"));
    state = setSelection(state, { anchor: { block: 0, offset: 3 }, focus: { block: 0, offset: 3 } });
    state = splitBlock(state);
    expect(state.doc.blocks[1].list?.type).toBe("bullet");
    expect(state.doc.blocks[1].quote).toBe(true);
    state = splitBlock(state);
    expect(state.doc.blocks[1].list).toBeUndefined();
    expect(state.doc.blocks[1].quote).toBe(true);
  });

  it("renderiza a lista dentro da citação", () => {
    const root = document.createElement("div");
    renderDoc(root, parseDocument("> - um\n> - dois"));
    expect(root.querySelectorAll("[data-list]").length).toBe(2);
    expect(root.querySelector("[data-quote]")).not.toBeNull();
  });
});

describe("rich-editor: listas dentro de callouts", () => {
  it("digitar \"- \" dentro de callout cria item de lista", () => {
    let state = createState(parseDocument('<div class="markdown-callout" data-emoji="💡">\n\nx\n\n</div>'));
    state = setSelection(state, { anchor: { block: 0, offset: 0 }, focus: { block: 0, offset: 0 } });
    state = insertText(state, "- ");
    state = applyMarkdownShortcut(state);
    expect(state.doc.blocks[0].list?.type).toBe("bullet");
    expect(state.doc.blocks[0].callout?.emoji).toBe("💡");
  });

  it("Enter num item vazio do callout sai só da lista", () => {
    let state = createState(parseDocument('<div class="markdown-callout" data-emoji="💡">\n\n- um\n\n</div>'));
    state = setSelection(state, { anchor: { block: 0, offset: 3 }, focus: { block: 0, offset: 3 } });
    state = splitBlock(state);
    state = splitBlock(state);
    expect(state.doc.blocks[1].list).toBeUndefined();
    expect(state.doc.blocks[1].callout?.emoji).toBe("💡");
  });
});
