import type { RichEditor } from "./editor";
import { createTable } from "./table";
import type { Mark, TextBlock } from "./model";
import { insertAtomAfterCaret, insertBlockAfterCaret, insertTable, patchBlocks, toggleMark, undo, redo } from "./operations";

// Comandos da barra e do menu do app (os mesmos nomes que o modo visual antigo usava), aplicados
// no motor próprio. Devolve false quando o comando não existe neste modo.

const MARK_KINDS: Record<string, Mark> = {
  bold: { type: "bold" },
  italic: { type: "italic" },
  strike: { type: "strike" },
  highlight: { type: "highlight" },
  subscript: { type: "subscript" },
  superscript: { type: "superscript" },
  code: { type: "code" },
};

export function applyRichCommand(kind: string, editor: RichEditor): boolean {
  if (kind in MARK_KINDS) {
    editor.dispatch(toggleMark(editor.state, MARK_KINDS[kind]));
    return true;
  }
  switch (kind) {
    case "heading":
    case "heading-2":
      editor.dispatch(patchBlocks(editor.state, { kind: "heading", level: 2 }));
      return true;
    case "heading-1":
      editor.dispatch(patchBlocks(editor.state, { kind: "heading", level: 1 }));
      return true;
    case "heading-3":
      editor.dispatch(patchBlocks(editor.state, { kind: "heading", level: 3 }));
      return true;
    case "quote":
      editor.dispatch(patchBlocks(editor.state, { quote: true }));
      return true;
    case "list":
      editor.dispatch(patchBlocks(editor.state, { list: { type: "bullet" } }));
      return true;
    case "ordered-list":
      editor.dispatch(patchBlocks(editor.state, { list: { type: "ordered" } }));
      return true;
    case "task":
      editor.dispatch(patchBlocks(editor.state, { list: { type: "task", checked: false } }));
      return true;
    case "table":
      editor.dispatch(insertTable(editor.state, 3, 2));
      return true;
    case "horizontal-rule": {
      const divider: TextBlock = { kind: "divider", runs: [] };
      editor.dispatch(insertBlockAfterCaret(editor.state, divider, 0));
      return true;
    }
    case "paragraph":
      editor.dispatch(patchBlocks(editor.state, { kind: "paragraph", level: undefined }));
      return true;
    case "callout":
      editor.dispatch(patchBlocks(editor.state, { callout: { emoji: "💡" } }));
      return true;
    // Itens do menu "/" que abrem um seletor ou um campo: o editor escuta os mesmos eventos.
    case "emoji":
      window.dispatchEvent(new CustomEvent("rich-editor:emoji"));
      return true;
    case "embed":
      window.dispatchEvent(new CustomEvent("rich-editor:embed"));
      return true;
    case "image-caption":
      window.dispatchEvent(new CustomEvent("rich-editor:image"));
      return true;
    case "button":
      editor.dispatch(insertAtomAfterCaret(editor.state, { type: "button", attrs: { label: "Botão", href: "https://" } }));
      return true;
    case "doc-link":
      editor.dispatch(insertAtomAfterCaret(editor.state, { type: "docLink", attrs: { label: "Abrir documento", path: "" } }));
      return true;
    case "reminder":
      editor.dispatch(insertAtomAfterCaret(editor.state, { type: "reminder", attrs: { at: new Date(Date.now() + 3600000).toISOString().slice(0, 16), message: "Lembrete" } }));
      return true;
    case "equation":
      editor.dispatch(insertAtomAfterCaret(editor.state, { type: "math", attrs: { latex: "x^2" } }));
      return true;
    case "undo":
      editor.dispatch(undo(editor.state));
      return true;
    case "redo":
      editor.dispatch(redo(editor.state));
      return true;
    default:
      return false;
  }
}

// Insere uma imagem (caminho relativo ao documento) como figura com legenda, depois do cursor.
export function insertFigure(editor: RichEditor, reference: string, alt: string): void {
  editor.dispatch(insertAtomAfterCaret(editor.state, { type: "figure", attrs: { src: reference, alt, caption: alt } }));
}

export { createTable };
