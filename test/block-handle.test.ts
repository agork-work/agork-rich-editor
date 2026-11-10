import { describe, expect, it } from "vitest";
import { blockText, createState, type EditorState } from "../src/model";
import { blockMarkdown, duplicateBlock, insertParagraphBelow, moveBlock, removeBlock } from "../src/operations";
import { parseDocument, serializeDocument } from "../src/document";

const md = (state: EditorState) => serializeDocument(state.doc);
const texts = (state: EditorState) => state.doc.blocks.map(blockText);
const docOf = (markdown: string) => createState(parseDocument(markdown));

const TABLE = "| x | y |\n| --- | --- |\n| 1 | 2 |";

describe("rich-editor: alça de bloco, mover", () => {
  it("move um parágrafo para o início e para o fim", () => {
    const state = docOf("A\n\nB\n\nC");
    expect(texts(moveBlock(state, 0, 3))).toEqual(["B", "C", "A"]);
    expect(texts(moveBlock(state, 2, 0))).toEqual(["C", "A", "B"]);
  });

  it("move para o meio e deixa o cursor no bloco movido", () => {
    const next = moveBlock(docOf("A\n\nB\n\nC"), 2, 1);
    expect(texts(next)).toEqual(["A", "C", "B"]);
    expect(next.selection.focus).toEqual({ block: 1, offset: 0 });
  });

  it("soltar o bloco no próprio lugar devolve o mesmo estado", () => {
    const state = docOf("A\n\nB\n\nC");
    expect(moveBlock(state, 1, 1)).toBe(state);
    expect(moveBlock(state, 1, 2)).toBe(state);
  });

  it("move a tabela inteira quando a alça está numa célula", () => {
    const state = docOf(`A\n\n${TABLE}\n\nB`);
    // Blocos: A(0), células 1..4, B(5). A alça na célula "1" (índice 3) leva a tabela para o topo.
    expect(md(moveBlock(state, 3, 0))).toBe(`${TABLE}\n\nA\n\nB`);
  });

  it("não parte a tabela: soltar dentro dela vai para a borda mais próxima", () => {
    const state = docOf(`A\n\n${TABLE}\n\nB`);
    // Gap 2 fica entre "x" e "y", perto do início: o parágrafo B entra antes da tabela.
    expect(md(moveBlock(state, 5, 2))).toBe(`A\n\nB\n\n${TABLE}`);
    // Gap 4 fica perto do fim da tabela: A passa a ficar depois dela.
    expect(md(moveBlock(state, 0, 4))).toBe(`${TABLE}\n\nA\n\nB`);
  });

  it("soltar a tabela dentro dela mesma não muda nada", () => {
    const state = docOf(`A\n\n${TABLE}`);
    expect(moveBlock(state, 1, 3)).toBe(state);
  });

  it("tabela movida para encostar em outra ganha um parágrafo separador", () => {
    const state = docOf(`${TABLE}\n\nA\n\n${TABLE}`);
    // Blocos: T1(0..3), A(4), T2(5..8). Mover T2 para o topo colocaria T1 logo depois dela.
    const next = moveBlock(state, 5, 0);
    expect(md(next)).toBe(`${TABLE}\n\n<p></p>\n\n${TABLE}\n\nA`);
    expect(next.selection.focus).toEqual({ block: 0, offset: 0 });
    // O separador sobrevive à ida e volta em Markdown (tabelas continuam separadas).
    expect(parseDocument(md(next)).blocks.filter((block) => block.table)).toHaveLength(8);
  });
});

describe("rich-editor: alça de bloco, duplicar e adicionar abaixo", () => {
  it("duplica um parágrafo logo abaixo e o cursor vai para a cópia", () => {
    const next = duplicateBlock(docOf("A\n\nB"), 0);
    expect(texts(next)).toEqual(["A", "A", "B"]);
    expect(next.selection.focus).toEqual({ block: 1, offset: 0 });
  });

  it("duplica a tabela inteira depois dela, separada por um parágrafo", () => {
    const next = duplicateBlock(docOf(`${TABLE}\n\nB`), 2);
    expect(md(next)).toBe(`${TABLE}\n\n<p></p>\n\n${TABLE}\n\nB`);
    expect(next.selection.focus.block).toBe(5);
  });

  it("a cópia não compartilha as marcas com o original", () => {
    const next = duplicateBlock(docOf("**forte**"), 0);
    expect(next.doc.blocks[1].runs).toEqual(next.doc.blocks[0].runs);
    expect(next.doc.blocks[1].runs).not.toBe(next.doc.blocks[0].runs);
  });

  it("adicionar abaixo de uma tabela cria parágrafo vazio depois dela", () => {
    const next = insertParagraphBelow(docOf(TABLE), 1);
    expect(texts(next)).toEqual(["x", "y", "1", "2", ""]);
    expect(next.selection.focus).toEqual({ block: 4, offset: 0 });
  });
});

describe("rich-editor: alça de bloco, copiar e excluir", () => {
  it("copia o Markdown de um parágrafo com as marcas", () => {
    expect(blockMarkdown(parseDocument("um **dois**\n\nTres"), 0)).toBe("um **dois**");
  });

  it("copia um item de lista sem os irmãos", () => {
    expect(blockMarkdown(parseDocument("- um\n- dois"), 1)).toBe("- dois");
  });

  it("copia a tabela inteira a partir de uma célula", () => {
    expect(blockMarkdown(parseDocument(`A\n\n${TABLE}`), 3)).toBe(TABLE);
  });

  it("copia título e bloco atômico no mesmo formato do documento", () => {
    expect(blockMarkdown(parseDocument("## Título\n\n$$x^2$$"), 0)).toBe("## Título");
    expect(blockMarkdown(parseDocument("## Título\n\n$$x^2$$"), 1)).toBe("$$x^2$$");
  });

  it("excluir uma célula remove a tabela inteira", () => {
    expect(md(removeBlock(docOf(`A\n\n${TABLE}\n\nB`), 3))).toBe("A\n\nB");
  });

  it("excluir o bloco entre duas tabelas não as funde", () => {
    const state = docOf(`${TABLE}\n\nP\n\n${TABLE}`);
    const next = removeBlock(state, 4);
    expect(md(next)).toBe(`${TABLE}\n\n<p></p>\n\n${TABLE}`);
    expect(parseDocument(md(next)).blocks.filter((block) => block.table)).toHaveLength(8);
  });

  it("excluir o último bloco deixa um parágrafo vazio", () => {
    const next = removeBlock(docOf("unico"), 0);
    expect(texts(next)).toEqual([""]);
  });
});
