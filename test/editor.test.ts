// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { RichEditor } from "../src/editor";
import { domToPosition, positionToDom, renderDoc } from "../src/dom";
import { parseDocument } from "../src/document";

// Simula um evento beforeinput do navegador.
function input(root: HTMLElement, inputType: string, data: string | null = null) {
  const event = new Event("beforeinput", { cancelable: true, bubbles: true });
  Object.defineProperty(event, "inputType", { value: inputType });
  Object.defineProperty(event, "data", { value: data });
  root.dispatchEvent(event);
}

let root: HTMLElement;

beforeEach(() => {
  document.body.innerHTML = "";
  root = document.createElement("div");
  document.body.appendChild(root);
});

describe("rich-editor: DOM", () => {
  it("renderiza blocos com índice, marcas e contêineres", () => {
    const doc = parseDocument("# Título\n\nUm **forte** e <u>sublinhado</u>.\n\n- item");
    renderDoc(root, doc);
    expect(root.querySelector('h1[data-block="0"]')?.textContent).toBe("Título");
    expect(root.querySelector('p[data-block="1"] strong')?.textContent).toBe("forte");
    expect(root.querySelector('p[data-block="1"] u')?.textContent).toBe("sublinhado");
    expect(root.querySelector('[data-block="2"]')?.getAttribute("data-list")).toBe("bullet");
  });

  it("converte posição do modelo em ponto do DOM e de volta", () => {
    renderDoc(root, parseDocument("Um **forte** fim"));
    const point = positionToDom(root, { block: 0, offset: 5 });
    expect(point).not.toBeNull();
    expect(domToPosition(root, point!.node, point!.offset)).toEqual({ block: 0, offset: 5 });
  });

  it("bloco vazio tem um <br> para o caret", () => {
    renderDoc(root, parseDocument("<p></p>"));
    expect(root.querySelector('[data-block="0"] br')).not.toBeNull();
  });
});

describe("rich-editor: entrada", () => {
  it("digitação chega ao modelo e ao DOM", () => {
    const editor = new RichEditor("");
    editor.mount(root);
    input(root, "insertText", "olá");
    expect(editor.markdown()).toBe("olá");
    expect(root.textContent).toBe("olá");
    editor.destroy();
  });

  it("Enter divide o parágrafo e Backspace apaga", () => {
    const editor = new RichEditor("ab");
    editor.mount(root);
    editor.dispatch({ ...editor.state, selection: { anchor: { block: 0, offset: 1 }, focus: { block: 0, offset: 1 } } });
    input(root, "insertParagraph");
    expect(editor.markdown()).toBe("a\n\nb");
    input(root, "deleteContentBackward");
    expect(editor.markdown()).toBe("ab");
    editor.destroy();
  });

  it("Cmd/Ctrl+Z desfaz a última digitação", () => {
    const editor = new RichEditor("");
    editor.mount(root);
    input(root, "insertText", "x");
    const event = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, cancelable: true });
    root.dispatchEvent(event);
    expect(editor.markdown()).toBe("");
    editor.destroy();
  });

  it("formatBold aplica negrito na seleção", () => {
    const editor = new RichEditor("texto");
    editor.mount(root);
    editor.dispatch({ ...editor.state, selection: { anchor: { block: 0, offset: 0 }, focus: { block: 0, offset: 5 } } });
    input(root, "formatBold");
    expect(editor.markdown()).toBe("**texto**");
    editor.destroy();
  });

  it("colar texto com quebras cria um parágrafo por linha", () => {
    const editor = new RichEditor("");
    editor.mount(root);
    const event = new Event("paste", { cancelable: true, bubbles: true });
    Object.defineProperty(event, "clipboardData", { value: { getData: () => "um\ndois" } });
    root.dispatchEvent(event);
    expect(editor.markdown()).toBe("um\n\ndois");
    editor.destroy();
  });
});
