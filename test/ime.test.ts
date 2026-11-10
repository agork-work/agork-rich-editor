// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { RichEditor } from "../src/editor";

// Eventos de composição (IME): o texto final entra na posição de antes da composição.
function compositionEnd(root: HTMLElement, data: string) {
  const event = new Event("compositionend", { bubbles: true });
  Object.defineProperty(event, "data", { value: data });
  root.dispatchEvent(event);
}

describe("rich-editor: composição de teclado (IME)", () => {
  it("o texto final entra na posição do cursor antes da composição", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    const editor = new RichEditor("abcdef");
    editor.mount(root);
    editor.dispatch({ ...editor.state, selection: { anchor: { block: 0, offset: 3 }, focus: { block: 0, offset: 3 } } });
    root.dispatchEvent(new Event("compositionstart", { bubbles: true }));
    compositionEnd(root, "xy");
    expect(editor.markdown()).toBe("abcxydef");
    editor.destroy();
    root.remove();
  });

  it("composição cancelada (sem texto) não altera o documento", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    const editor = new RichEditor("abc");
    editor.mount(root);
    editor.dispatch({ ...editor.state, selection: { anchor: { block: 0, offset: 1 }, focus: { block: 0, offset: 1 } } });
    root.dispatchEvent(new Event("compositionstart", { bubbles: true }));
    compositionEnd(root, "");
    expect(editor.markdown()).toBe("abc");
    editor.destroy();
    root.remove();
  });
});
