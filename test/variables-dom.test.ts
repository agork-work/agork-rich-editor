// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { domToPosition, positionToDom, renderDoc } from "../src/dom";
import { parseDocument } from "../src/document";

describe("rich-editor: variáveis no DOM", () => {
  it("o texto continua igual e as posições de caractere atravessam o token", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    renderDoc(root, parseDocument("{{a}} texto"), { a: "1" });
    expect(root.textContent).toContain("{{a}} texto");
    expect(root.querySelector(".rich-var")?.getAttribute("data-value")).toBe("1");
    for (const offset of [0, 2, 5, 6, 10]) {
      const dom = positionToDom(root, { block: 0, offset });
      expect(dom).not.toBeNull();
      expect(domToPosition(root, dom!.node, dom!.offset)).toEqual({ block: 0, offset });
    }
    root.remove();
  });

  it("variável desconhecida fica marcada sem valor", () => {
    const root = document.createElement("div");
    renderDoc(root, parseDocument("{{zz}}"), {});
    expect(root.querySelector(".rich-var-missing")).not.toBeNull();
    expect(root.querySelector(".rich-var")?.hasAttribute("data-value")).toBeFalsy();
  });

  it("mudar o valor redesenha o token com o novo valor", () => {
    const root = document.createElement("div");
    const doc = parseDocument("Oi {{nome}}");
    renderDoc(root, doc, { nome: "Ana" });
    expect(root.querySelector(".rich-var")?.getAttribute("data-value")).toBe("Ana");
    renderDoc(root, doc, { nome: "Bia" });
    expect(root.querySelector(".rich-var")?.getAttribute("data-value")).toBe("Bia");
  });
});
