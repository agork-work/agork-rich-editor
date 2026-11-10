import { describe, expect, it } from "vitest";
import { parseDocument as parseDoc, serializeDocument as serializeDoc } from "../src/document";

// Ida e volta: texto -> documento -> texto. O que volta tem que ser igual ao que entrou.
const roundTrip = (markdown: string) => serializeDoc(parseDoc(markdown));

describe("rich-editor: Markdown + HTML", () => {
  it("parágrafo simples e títulos", () => {
    const md = "# Título\n\n## Subtítulo\n\nTexto comum.";
    expect(roundTrip(md)).toBe(md);
  });

  it("negrito, itálico e tachado", () => {
    expect(roundTrip("Um **forte**, um *inclinado* e um ~~riscado~~.")).toBe("Um **forte**, um *inclinado* e um ~~riscado~~.");
  });

  it("código inline", () => {
    expect(roundTrip("Use `npm test` aqui.")).toBe("Use `npm test` aqui.");
  });

  it("código dentro de negrito", () => {
    expect(roundTrip("Um **`código`** forte.")).toBe("Um **`código`** forte.");
  });

  it("link", () => {
    expect(roundTrip("Veja [a documentação](https://exemplo.com) agora.")).toBe("Veja [a documentação](https://exemplo.com) agora.");
  });

  it("sublinhado, destaque, sub e sobrescrito em HTML", () => {
    const md = "Um <u>sublinhado</u>, <mark>destaque</mark>, H<sub>2</sub>O e x<sup>2</sup>.";
    expect(roundTrip(md)).toBe(md);
  });

  it("cor do texto", () => {
    const md = 'Texto <span style="color: #e5484d">vermelho</span> normal.';
    expect(roundTrip(md)).toBe(md);
  });

  it("marcas combinadas no mesmo trecho", () => {
    // Forma canônica: marcas HTML por fora, Markdown por dentro. O texto e as marcas são os mesmos.
    const md = "Um <u>**forte e sublinhado**</u> fim.";
    expect(roundTrip(md)).toBe(md);
  });

  it("alinhamento e recuo de parágrafo", () => {
    const md = '<p style="text-align: center">Centro</p>\n\n<p style="margin-left: 4em">Recuo</p>';
    expect(roundTrip(md)).toBe(md);
  });

  it("título alinhado mantém o nível", () => {
    const md = '<h2 style="text-align: right">Direita</h2>';
    expect(roundTrip(md)).toBe(md);
  });

  it("caracteres especiais no texto são escapados e voltam", () => {
    const md = "Preço \\* 2 e a barra \\\\ e colchete \\[x].";
    expect(parseDoc(md).blocks[0].runs.map((run) => run.text).join("")).toBe("Preço * 2 e a barra \\ e colchete [x].");
    expect(roundTrip(md)).toBe(md);
  });

  it("parágrafo vazio é preservado", () => {
    const md = "Antes\n\n<p></p>\n\nDepois";
    expect(roundTrip(md)).toBe(md);
  });
});
