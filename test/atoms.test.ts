import { describe, expect, it } from "vitest";
import { createState, type EditorState } from "../src/model";
import { deleteBackward, insertAtomAfterCaret, insertText, setAtomAttrs, setSelection } from "../src/operations";
import { parseDocument, serializeDocument } from "../src/document";

const rt = (markdown: string) => serializeDocument(parseDocument(markdown));

describe("rich-editor: blocos atômicos", () => {
  it("imagem com legenda vai e volta", () => {
    const md = '<figure class="markdown-figure"><img src="images/foto.png" alt="Foto"><figcaption>Legenda</figcaption></figure>';
    expect(rt(md)).toBe(md);
  });

  it("botão, link para arquivo e lembrete voltam iguais", () => {
    const md = [
      '<div class="markdown-button" data-href="https://exemplo.com">Abrir</div>',
      '<div class="markdown-doc-link" data-path="notas/ideias.md">Ideias</div>',
      '<div class="markdown-reminder" data-at="2030-01-15T09:30">Ligar</div>',
    ].join("\n\n");
    expect(rt(md)).toBe(md);
  });

  it("equação de exibição volta igual", () => {
    expect(rt("$$x^2 + 1$$")).toBe("$$x^2 + 1$$");
  });

  it("digitar num bloco atômico não altera o bloco", () => {
    let state: EditorState = createState(parseDocument("$$x$$"));
    state = setSelection(state, { anchor: { block: 0, offset: 0 }, focus: { block: 0, offset: 0 } });
    state = insertText(state, "abc");
    expect(serializeDocument(state.doc)).toBe("$$x$$");
  });

  it("insere um botão depois do cursor e permite editar o rótulo", () => {
    let state = createState(parseDocument("Antes"));
    state = insertAtomAfterCaret(state, { type: "button", attrs: { label: "Ok", href: "https://x" } });
    state = setAtomAttrs(state, 1, { label: "Enviar" });
    expect(serializeDocument(state.doc)).toBe('Antes\n\n<div class="markdown-button" data-href="https://x">Enviar</div>');
  });

  it("imagem com largura, rotação e recorte vai e volta", () => {
    const md = '<figure class="markdown-figure"><img src="img/a.png" alt="A" style="width: 320px; transform: rotate(90deg); clip-path: inset(10% 5% 0% 2%)"><figcaption>Com recorte</figcaption></figure>';
    expect(rt(md)).toBe(md);
  });

  it("imagem em card com legenda oculta vai e volta", () => {
    const md = '<figure class="markdown-figure markdown-figure-card" data-caption-hidden="1"><img src="img/a.png" alt="A"><figcaption>Nome</figcaption></figure>';
    expect(rt(md)).toBe(md);
  });

  it("Backspace logo depois de um botão remove o botão, não a linha de baixo", () => {
    const md = '<div class="markdown-button" data-href="https://x">Abrir</div>\n\nTexto de baixo';
    let state = createState(parseDocument(md));
    state = setSelection(state, { anchor: { block: 1, offset: 0 }, focus: { block: 1, offset: 0 } });
    state = deleteBackward(state);
    expect(serializeDocument(state.doc)).toBe("Texto de baixo");
  });
});
