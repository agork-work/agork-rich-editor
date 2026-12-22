import { describe, expect, it } from "vitest";
import {
  DEFAULT_TOOLBAR_ITEMS,
  RICH_COMMANDS,
  applyRichCommand,
  getSlashCommands,
  resolveToolbarItems,
} from "../src/richCommands";
import { RichEditor } from "../src/editor";

describe("catálogo unificado de comandos e barra configurável", () => {
  it("resolveToolbarItems respeita false, true e lista customizada", () => {
    expect(resolveToolbarItems(false)).toEqual([]);
    expect(resolveToolbarItems(undefined)).toEqual([]);

    const defaults = resolveToolbarItems(true);
    expect(defaults.map((item) => item.id)).toEqual([...DEFAULT_TOOLBAR_ITEMS]);

    const custom = resolveToolbarItems(["bold", "table", "heading-1"]);
    expect(custom.map((item) => item.id)).toEqual(["bold", "table", "heading-1"]);
  });

  it("getSlashCommands expõe todos os recursos de bloco, inline, alinhamento e inserção sem duplicar embed", () => {
    const slashIds = getSlashCommands().map((item) => item.id);
    expect(slashIds).toContain("code-block");
    expect(slashIds).toContain("columns-2");
    expect(slashIds).toContain("align-center");
    expect(slashIds).toContain("indent-increase");
    expect(slashIds).toContain("bold");
    expect(slashIds).toContain("subscript");
    expect(slashIds).toContain("doc-link");
    expect(slashIds.filter((id) => id === "embed")).toHaveLength(1);
    expect(RICH_COMMANDS.length).toBeGreaterThanOrEqual(slashIds.length);
  });

  it("applyRichCommand executa comandos unificados e alias legado", () => {
    const editor = new RichEditor("Linha");
    expect(applyRichCommand("heading", editor)).toBe(true);
    expect(editor.state.doc.blocks[0].kind).toBe("heading");
    expect(editor.state.doc.blocks[0].level).toBe(2);

    expect(applyRichCommand("indent-increase", editor)).toBe(true);
    expect(editor.state.doc.blocks[0].indent).toBe(1);

    expect(applyRichCommand("indent-decrease", editor)).toBe(true);
    expect(editor.state.doc.blocks[0].indent).toBeUndefined();

    expect(applyRichCommand("reminder", editor)).toBe(true);
    const reminder = editor.state.doc.blocks.find((b) => b.atom?.type === "reminder");
    expect(reminder?.atom?.attrs.emoji).toBe("⏰");

    expect(applyRichCommand("comando-inexistente", editor)).toBe(false);
  });
});
