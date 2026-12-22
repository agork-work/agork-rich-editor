import type { RichEditor } from "./editor";
import { createTable } from "./table";
import type { Mark, TextBlock } from "./model";
import {
  insertAtomAfterCaret,
  insertBlockAfterCaret,
  insertParagraphBelow,
  insertTable,
  patchBlocks,
  redo,
  toggleMark,
  undo,
} from "./operations";

// Catálogo unificado de comandos do editor: fonte única para a barra de tarefas configurável,
// o menu "/" e chamadas diretas via `applyRichCommand`.

const localDateTime = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export type RichCommandId =
  | "undo"
  | "redo"
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "code"
  | "highlight"
  | "subscript"
  | "superscript"
  | "math"
  | "paragraph"
  | "heading-1"
  | "heading-2"
  | "heading-3"
  | "heading-4"
  | "heading-5"
  | "ordered-list"
  | "list"
  | "task"
  | "quote"
  | "callout"
  | "code-block"
  | "horizontal-rule"
  | "align-left"
  | "align-center"
  | "align-right"
  | "indent-increase"
  | "indent-decrease"
  | "image-caption"
  | "embed"
  | "table"
  | "columns-2"
  | "columns-3"
  | "columns-4"
  | "columns-5"
  | "button"
  | "doc-link"
  | "reminder"
  | "equation"
  | "emoji";

export type RichCommandGroup = "history" | "inline" | "basic" | "align" | "common";

export type ToolbarConfig = boolean | readonly RichCommandId[];

export type RichCommandDefinition = {
  id: RichCommandId;
  labelPt: string;
  labelEn: string;
  icon: string;
  group: RichCommandGroup;
  slashGroup?: "basic" | "common";
  run: (editor: RichEditor) => void;
};

const markCommand = (
  id: RichCommandId,
  labelPt: string,
  labelEn: string,
  icon: string,
  mark: Mark,
): RichCommandDefinition => ({
  id,
  labelPt,
  labelEn,
  icon,
  group: "inline",
  slashGroup: "common",
  run: (editor) => editor.dispatch(toggleMark(editor.state, mark)),
});

const insertColumns = (editor: RichEditor, count: number) => {
  editor.dispatch(patchBlocks(editor.state, { column: { index: 0 } }));
  for (let column = 1; column < count; column += 1) {
    const next = insertParagraphBelow(editor.state, editor.state.selection.focus.block);
    editor.dispatch(patchBlocks(next, { column: { index: column } }));
  }
};

export const RICH_COMMANDS: readonly RichCommandDefinition[] = [
  // Histórico
  {
    id: "undo",
    labelPt: "Desfazer",
    labelEn: "Undo",
    icon: "↶",
    group: "history",
    run: (editor) => editor.dispatch(undo(editor.state)),
  },
  {
    id: "redo",
    labelPt: "Refazer",
    labelEn: "Redo",
    icon: "↷",
    group: "history",
    run: (editor) => editor.dispatch(redo(editor.state)),
  },

  // Básico (blocos de texto e estrutura)
  {
    id: "paragraph",
    labelPt: "Texto",
    labelEn: "Text",
    icon: "T",
    group: "basic",
    slashGroup: "basic",
    run: (editor) =>
      editor.dispatch(patchBlocks(editor.state, { kind: "paragraph", level: undefined, language: undefined })),
  },
  {
    id: "heading-1",
    labelPt: "Título 1",
    labelEn: "Heading 1",
    icon: "H1",
    group: "basic",
    slashGroup: "basic",
    run: (editor) => editor.dispatch(patchBlocks(editor.state, { kind: "heading", level: 1 })),
  },
  {
    id: "heading-2",
    labelPt: "Título 2",
    labelEn: "Heading 2",
    icon: "H2",
    group: "basic",
    slashGroup: "basic",
    run: (editor) => editor.dispatch(patchBlocks(editor.state, { kind: "heading", level: 2 })),
  },
  {
    id: "heading-3",
    labelPt: "Título 3",
    labelEn: "Heading 3",
    icon: "H3",
    group: "basic",
    slashGroup: "basic",
    run: (editor) => editor.dispatch(patchBlocks(editor.state, { kind: "heading", level: 3 })),
  },
  {
    id: "heading-4",
    labelPt: "Título 4",
    labelEn: "Heading 4",
    icon: "H4",
    group: "basic",
    slashGroup: "basic",
    run: (editor) => editor.dispatch(patchBlocks(editor.state, { kind: "heading", level: 4 })),
  },
  {
    id: "heading-5",
    labelPt: "Título 5",
    labelEn: "Heading 5",
    icon: "H5",
    group: "basic",
    slashGroup: "basic",
    run: (editor) => editor.dispatch(patchBlocks(editor.state, { kind: "heading", level: 5 })),
  },
  {
    id: "ordered-list",
    labelPt: "Lista numerada",
    labelEn: "Numbered list",
    icon: "1.",
    group: "basic",
    slashGroup: "basic",
    run: (editor) => editor.dispatch(patchBlocks(editor.state, { list: { type: "ordered" } })),
  },
  {
    id: "list",
    labelPt: "Lista com marcadores",
    labelEn: "Bulleted list",
    icon: "•",
    group: "basic",
    slashGroup: "basic",
    run: (editor) => editor.dispatch(patchBlocks(editor.state, { list: { type: "bullet" } })),
  },
  {
    id: "task",
    labelPt: "Lista de tarefas",
    labelEn: "Task list",
    icon: "☑",
    group: "basic",
    slashGroup: "basic",
    run: (editor) => editor.dispatch(patchBlocks(editor.state, { list: { type: "task", checked: false } })),
  },
  {
    id: "quote",
    labelPt: "Citação",
    labelEn: "Quote",
    icon: "❝",
    group: "basic",
    slashGroup: "basic",
    run: (editor) => editor.dispatch(patchBlocks(editor.state, { quote: true })),
  },
  {
    id: "callout",
    labelPt: "Callout",
    labelEn: "Callout",
    icon: "▭",
    group: "basic",
    slashGroup: "basic",
    run: (editor) => editor.dispatch(patchBlocks(editor.state, { callout: { emoji: "💡" } })),
  },
  {
    id: "code-block",
    labelPt: "Bloco de código",
    labelEn: "Code block",
    icon: "code",
    group: "basic",
    slashGroup: "basic",
    run: (editor) => {
      const current = editor.state.doc.blocks[editor.state.selection.anchor.block];
      if (current?.kind === "code") {
        editor.dispatch(patchBlocks(editor.state, { kind: "paragraph", language: undefined }));
      } else {
        editor.dispatch(patchBlocks(editor.state, { kind: "code", level: undefined }));
      }
    },
  },
  {
    id: "horizontal-rule",
    labelPt: "Divisor",
    labelEn: "Divider",
    icon: "―",
    group: "basic",
    slashGroup: "basic",
    run: (editor) => {
      const divider: TextBlock = { kind: "divider", runs: [] };
      editor.dispatch(insertBlockAfterCaret(editor.state, divider, 0));
    },
  },

  // Formatação inline
  markCommand("bold", "Negrito", "Bold", "bold", { type: "bold" }),
  markCommand("italic", "Itálico", "Italic", "italic", { type: "italic" }),
  markCommand("underline", "Sublinhado", "Underline", "underline", { type: "underline" }),
  markCommand("strike", "Tachado", "Strikethrough", "strike", { type: "strike" }),
  markCommand("code", "Código inline", "Inline code", "code", { type: "code" }),
  markCommand("highlight", "Destaque", "Highlight", "highlight", { type: "highlight" }),
  markCommand("subscript", "Subscrito", "Subscript", "x₂", { type: "subscript" }),
  markCommand("superscript", "Sobrescrito", "Superscript", "x²", { type: "superscript" }),
  markCommand("math", "Equação inline", "Inline equation", "math", { type: "math" }),

  // Alinhamento e recuo
  {
    id: "align-left",
    labelPt: "Alinhar à esquerda",
    labelEn: "Align left",
    icon: "align",
    group: "align",
    slashGroup: "common",
    run: (editor) => editor.dispatch(patchBlocks(editor.state, { align: "left" })),
  },
  {
    id: "align-center",
    labelPt: "Centralizar",
    labelEn: "Align center",
    icon: "align",
    group: "align",
    slashGroup: "common",
    run: (editor) => editor.dispatch(patchBlocks(editor.state, { align: "center" })),
  },
  {
    id: "align-right",
    labelPt: "Alinhar à direita",
    labelEn: "Align right",
    icon: "align",
    group: "align",
    slashGroup: "common",
    run: (editor) => editor.dispatch(patchBlocks(editor.state, { align: "right" })),
  },
  {
    id: "indent-increase",
    labelPt: "Aumentar recuo",
    labelEn: "Increase indent",
    icon: "indent",
    group: "align",
    slashGroup: "common",
    run: (editor) => {
      const current = editor.state.doc.blocks[editor.state.selection.anchor.block];
      editor.dispatch(patchBlocks(editor.state, { indent: Math.min(6, (current?.indent ?? 0) + 1) }));
    },
  },
  {
    id: "indent-decrease",
    labelPt: "Diminuir recuo",
    labelEn: "Decrease indent",
    icon: "indent",
    group: "align",
    slashGroup: "common",
    run: (editor) => {
      const current = editor.state.doc.blocks[editor.state.selection.anchor.block];
      editor.dispatch(patchBlocks(editor.state, { indent: Math.max(0, (current?.indent ?? 0) - 1) || undefined }));
    },
  },

  // Comuns (inserção de mídia, blocos atômicos e layouts)
  {
    id: "image-caption",
    labelPt: "Imagem com legenda",
    labelEn: "Image with caption",
    icon: "image",
    group: "common",
    slashGroup: "common",
    run: (editor) => {
      editor.dom?.dispatchEvent(new CustomEvent("rich-editor:image"));
    },
  },
  {
    id: "embed",
    labelPt: "Vídeo, arquivo ou link embutido",
    labelEn: "Video, file or embedded link",
    icon: "video",
    group: "common",
    slashGroup: "common",
    run: (editor) => {
      editor.dom?.dispatchEvent(new CustomEvent("rich-editor:embed"));
    },
  },
  {
    id: "table",
    labelPt: "Tabela",
    labelEn: "Table",
    icon: "table",
    group: "common",
    slashGroup: "common",
    run: (editor) => editor.dispatch(insertTable(editor.state, 2, 2)),
  },
  {
    id: "columns-2",
    labelPt: "2 colunas",
    labelEn: "2 columns",
    icon: "columns",
    group: "common",
    slashGroup: "common",
    run: (editor) => insertColumns(editor, 2),
  },
  {
    id: "columns-3",
    labelPt: "3 colunas",
    labelEn: "3 columns",
    icon: "columns",
    group: "common",
    slashGroup: "common",
    run: (editor) => insertColumns(editor, 3),
  },
  {
    id: "columns-4",
    labelPt: "4 colunas",
    labelEn: "4 columns",
    icon: "columns",
    group: "common",
    slashGroup: "common",
    run: (editor) => insertColumns(editor, 4),
  },
  {
    id: "columns-5",
    labelPt: "5 colunas",
    labelEn: "5 columns",
    icon: "columns",
    group: "common",
    slashGroup: "common",
    run: (editor) => insertColumns(editor, 5),
  },
  {
    id: "button",
    labelPt: "Botão",
    labelEn: "Button",
    icon: "button",
    group: "common",
    slashGroup: "common",
    run: (editor) =>
      editor.dispatch(insertAtomAfterCaret(editor.state, { type: "button", attrs: { label: "Botão", href: "https://" } })),
  },
  {
    id: "doc-link",
    labelPt: "Link para arquivo",
    labelEn: "File link",
    icon: "📄",
    group: "common",
    slashGroup: "common",
    run: (editor) =>
      editor.dispatch(insertAtomAfterCaret(editor.state, { type: "docLink", attrs: { label: "Abrir documento", path: "" } })),
  },
  {
    id: "reminder",
    labelPt: "Lembrete",
    labelEn: "Reminder",
    icon: "reminder",
    group: "common",
    slashGroup: "common",
    run: (editor) =>
      editor.dispatch(
        insertAtomAfterCaret(editor.state, {
          type: "reminder",
          attrs: { at: localDateTime(new Date(Date.now() + 3600000)), message: "Lembrete", emoji: "⏰" },
        }),
      ),
  },
  {
    id: "equation",
    labelPt: "Equação",
    labelEn: "Equation",
    icon: "∑",
    group: "common",
    slashGroup: "common",
    run: (editor) => editor.dispatch(insertAtomAfterCaret(editor.state, { type: "math", attrs: { latex: "x^2" } })),
  },
  {
    id: "emoji",
    labelPt: "Emoji",
    labelEn: "Emoji",
    icon: "😀",
    group: "common",
    slashGroup: "common",
    run: (editor) => {
      editor.dom?.dispatchEvent(new CustomEvent("rich-editor:emoji"));
    },
  },
];

const COMMAND_BY_ID = new Map<string, RichCommandDefinition>(RICH_COMMANDS.map((cmd) => [cmd.id, cmd]));

// Aliases legados mantidos para compatibilidade com chamadas antigas.
const COMMAND_ALIASES: Record<string, RichCommandId> = {
  heading: "heading-2",
};

export const DEFAULT_TOOLBAR_ITEMS: readonly RichCommandId[] = [
  "undo",
  "redo",
  "bold",
  "italic",
  "underline",
  "strike",
  "code",
  "highlight",
  "heading-1",
  "heading-2",
  "heading-3",
  "list",
  "ordered-list",
  "task",
  "quote",
  "code-block",
  "align-left",
  "align-center",
  "align-right",
  "table",
  "image-caption",
  "embed",
  "callout",
  "horizontal-rule",
  "emoji",
];

export function resolveToolbarItems(config?: ToolbarConfig): RichCommandDefinition[] {
  if (!config) return [];
  const ids = config === true ? DEFAULT_TOOLBAR_ITEMS : config;
  const resolved: RichCommandDefinition[] = [];
  for (const id of ids) {
    const cmd = COMMAND_BY_ID.get(COMMAND_ALIASES[id] ?? id);
    if (cmd) resolved.push(cmd);
  }
  return resolved;
}

export function getSlashCommands(): RichCommandDefinition[] {
  return RICH_COMMANDS.filter((cmd) => cmd.slashGroup !== undefined);
}

export function applyRichCommand(kind: string, editor: RichEditor): boolean {
  editor.syncSelection();
  const cmd = COMMAND_BY_ID.get(COMMAND_ALIASES[kind] ?? kind);
  if (!cmd) return false;
  cmd.run(editor);
  return true;
}

// Insere uma imagem (caminho relativo ao documento) como figura com legenda, depois do cursor.
export function insertFigure(editor: RichEditor, reference: string, alt: string): void {
  editor.dispatch(insertAtomAfterCaret(editor.state, { type: "figure", attrs: { src: reference, alt, caption: alt } }));
}

export { createTable };
