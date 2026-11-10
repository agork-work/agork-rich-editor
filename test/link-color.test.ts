import { describe, expect, it } from "vitest";
import { parseDocument, serializeDocument } from "../src/document";
import { createState, type EditorState } from "../src/model";
import { setMarkOfType, setSelection } from "../src/operations";

const select = (state: EditorState, from: number, to: number) =>
  setSelection(state, { anchor: { block: 0, offset: from }, focus: { block: 0, offset: to } });

describe("rich-editor: link e cor na seleção", () => {
  it("aplica link no trecho selecionado e volta igual", () => {
    let state = select(createState(parseDocument("veja o site agora")), 5, 11);
    state = setMarkOfType(state, "link", { type: "link", href: "https://exemplo.com" });
    expect(serializeDocument(state.doc)).toBe("veja [o site](https://exemplo.com) agora");
  });

  it("trocar o link substitui o anterior, não empilha", () => {
    let state = select(createState(parseDocument("[site](https://a.com)")), 0, 4);
    state = setMarkOfType(state, "link", { type: "link", href: "https://b.com" });
    expect(serializeDocument(state.doc)).toBe("[site](https://b.com)");
  });

  it("aplica cor e remove com null", () => {
    let state = select(createState(parseDocument("texto colorido")), 0, 5);
    state = setMarkOfType(state, "color", { type: "color", color: "#e5484d" });
    expect(serializeDocument(state.doc)).toBe('<span style="color: #e5484d">texto</span> colorido');
    state = setMarkOfType(state, "color", null);
    expect(serializeDocument(state.doc)).toBe("texto colorido");
  });
});
