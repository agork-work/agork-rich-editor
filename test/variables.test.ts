import { describe, expect, it } from "vitest";
import { readVariables, resolveVariables, splitFrontMatter, writeVariables } from "../src/variables";

describe("rich-editor: variáveis do documento", () => {
  it("lê os valores do bloco variables do front matter", () => {
    const md = "---\ntitle: Contrato\nvariables:\n  cliente: Acme\n  valor: 1500\n---\n\nOlá {{cliente}}";
    expect(readVariables(md)).toEqual({ cliente: "Acme", valor: "1500" });
  });

  it("sem front matter não há variáveis", () => {
    expect(readVariables("Olá {{cliente}}")).toEqual({});
  });

  it("grava as variáveis mantendo as outras chaves do front matter", () => {
    const md = "---\ntitle: Contrato\n---\n\nTexto";
    const next = writeVariables(md, { cliente: "Acme" });
    expect(next).toBe("---\ntitle: Contrato\nvariables:\n  cliente: Acme\n---\n\nTexto");
    expect(readVariables(next)).toEqual({ cliente: "Acme" });
  });

  it("trocar os valores substitui o bloco antigo", () => {
    const first = writeVariables("---\ntitle: X\n---\nCorpo", { a: "1", b: "2" });
    const second = writeVariables(first, { a: "9" });
    expect(second).toBe("---\ntitle: X\nvariables:\n  a: 9\n---\nCorpo");
  });

  it("sem valores o bloco some e o corpo fica igual", () => {
    const md = "---\ntitle: X\nvariables:\n  a: 1\n---\nCorpo";
    expect(writeVariables(md, {})).toBe("---\ntitle: X\n---\nCorpo");
    expect(writeVariables("Só texto", {})).toBe("Só texto");
  });

  it("cria front matter quando o documento não tinha", () => {
    expect(writeVariables("Corpo", { nome: "Gilson" })).toBe("---\nvariables:\n  nome: Gilson\n---\nCorpo");
  });

  it("ignora nomes inválidos e quebras de linha no valor", () => {
    const next = writeVariables("Corpo", { "com espaço": "x", ok: "linha\num" });
    expect(next).toBe("---\nvariables:\n  ok: linha um\n---\nCorpo");
  });

  it("separa o front matter do corpo", () => {
    expect(splitFrontMatter("---\na: 1\n---\nCorpo")).toEqual({ front: "---\na: 1\n---\n", body: "Corpo" });
    expect(splitFrontMatter("Corpo")).toEqual({ front: "", body: "Corpo" });
  });

  it("resolve tokens conhecidos e mantém os desconhecidos", () => {
    expect(resolveVariables("Oi {{ nome }}, {{x}}", { nome: "Ana" })).toBe("Oi Ana, {{x}}");
  });

  it("régua horizontal com texto entre duas réguas não é front matter", () => {
    const md = "---\n\nTexto\n\n---\n\nResto";
    expect(splitFrontMatter(md)).toEqual({ front: "", body: md });
    expect(readVariables(md)).toEqual({});
    expect(writeVariables(md, {})).toBe(md);
  });
});
