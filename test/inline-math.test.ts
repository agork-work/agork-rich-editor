import { describe, expect, it } from "vitest";
import { parseDocument, serializeDocument } from "../src/document";
import { createState, blockText } from "../src/model";
import { setSelection, toggleMark } from "../src/operations";

describe("rich-editor: equação inline", () => {
  it("$...$ vai e volta em Markdown", () => {
    const text = "A fórmula $x^2 + y$ aparece no meio.";
    expect(serializeDocument(parseDocument(text))).toBe(text);
  });

  it("o trecho vira uma run com a marca math", () => {
    const run = parseDocument("a $b$ c").blocks[0].runs.find((item) => item.text === "b");
    expect(run?.marks.some((mark) => mark.type === "math")).toBe(true);
  });

  it("cifrão de texto (preço) não vira equação e volta escapado", () => {
    const text = "Custa \\$5 e \\$10 hoje";
    const doc = parseDocument(text);
    expect(blockText(doc.blocks[0])).toBe("Custa $5 e $10 hoje");
    expect(serializeDocument(doc)).toBe(text);
  });

  it("espaço logo depois do abre não forma equação", () => {
    expect(parseDocument("$ x $").blocks[0].runs.some((run) => run.marks.some((mark) => mark.type === "math"))).toBe(false);
  });

  it("aplicar a marca math à seleção envolve o texto em $...$", () => {
    let state = createState(parseDocument("x^2 + 1"));
    state = setSelection(state, { anchor: { block: 0, offset: 0 }, focus: { block: 0, offset: 7 } });
    expect(serializeDocument(toggleMark(state, { type: "math" }).doc)).toBe("$x^2 + 1$");
  });
});
