// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderDoc } from "../src/dom";
import { parseDocument } from "../src/document";

describe("rich-editor: números de lista numerada no DOM", () => {
  it("cada item numerado recebe o próprio número", () => {
    const root = document.createElement("div");
    renderDoc(root, parseDocument("1. Feijão\n2. Feijoada\n3. Xablau"));
    const items = Array.from(root.querySelectorAll("[data-list='ordered']"));
    expect(items.map((item) => item.getAttribute("data-number"))).toEqual(["1", "2", "3"]);
  });
});
