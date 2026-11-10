import { describe, expect, it } from "vitest";
import { parseDocument, serializeDocument } from "../src/document";

const roundTrip = (markdown: string) => serializeDocument(parseDocument(markdown));

describe("rich-editor: blocos aninhados", () => {
  it("lista com marcadores", () => {
    const md = "- primeiro\n- segundo";
    expect(roundTrip(md)).toBe(md);
  });

  it("lista numerada", () => {
    const md = "1. um\n2. dois";
    expect(roundTrip(md)).toBe(md);
  });

  it("lista de tarefas marcada e desmarcada", () => {
    const md = "- [ ] pendente\n- [x] feito";
    expect(roundTrip(md)).toBe(md);
  });

  it("citação com dois parágrafos", () => {
    const md = "> primeiro\n>\n> segundo";
    expect(roundTrip(md)).toBe(md);
  });

  it("lista dentro de citação", () => {
    const md = "> - item";
    expect(roundTrip(md)).toBe(md);
  });

  it("callout com emoji, cor e dois blocos", () => {
    const md = '<div class="markdown-callout" data-emoji="⚠️" data-color="red">\n\nAtenção\n\nSegunda linha\n\n</div>';
    expect(roundTrip(md)).toBe('<div class="markdown-callout" data-emoji="⚠️" data-color="red">\n\nAtenção\n\nSegunda linha\n\n</div>');
  });

  it("colunas com dois blocos de conteúdo", () => {
    const md = '<div class="markdown-columns">\n<div class="markdown-column">\n\nEsquerda\n\n</div>\n<div class="markdown-column">\n\nDireita\n\n</div>\n</div>';
    expect(roundTrip(md)).toBe(md);
  });

  it("divisor", () => {
    const md = "Antes\n\n---\n\nDepois";
    expect(roundTrip(md)).toBe(md);
  });

  it("texto simples continua igual", () => {
    const md = "# Título\n\nUm parágrafo com **negrito**.";
    expect(roundTrip(md)).toBe(md);
  });
});
