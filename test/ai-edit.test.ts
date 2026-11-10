import { describe, expect, it } from "vitest";
import { parseDocument, serializeDocument } from "../src/document";
import { cleanSuggestion, replaceCapturedRange, selectedPlainText } from "../src/aiEdit";
import { createState, type EditorState, type Selection } from "../src/model";

const select = (anchor: [number, number], focus: [number, number]): Selection => ({
  anchor: { block: anchor[0], offset: anchor[1] },
  focus: { block: focus[0], offset: focus[1] },
});

describe("rich-editor: sugestão de IA sobre a seleção", () => {
  it("captura o texto da seleção em um ou mais parágrafos", () => {
    const doc = parseDocument("Olá mundo\n\nSegundo parágrafo");
    expect(selectedPlainText(doc, select([0, 4], [0, 9]))).toBe("mundo");
    expect(selectedPlainText(doc, select([0, 4], [1, 7]))).toBe("mundo\nSegundo");
    expect(selectedPlainText(doc, select([0, 3], [0, 3]))).toBe("");
  });

  it("troca só o trecho selecionado e desfaz em um passo", () => {
    const state: EditorState = createState(parseDocument("Olá mundo, tudo bem"));
    const selection = select([0, 4], [0, 9]);
    const captured = { selection, text: "mundo" };
    const next = replaceCapturedRange(state, captured, "pessoal");
    expect(next).not.toBeNull();
    expect(serializeDocument(next!.doc).trim()).toBe("Olá pessoal, tudo bem");
    const undone = { ...next!, selection: next!.selection };
    expect(undone.undo.length).toBe(state.undo.length + 1);
  });

  it("aceita sugestão com várias linhas", () => {
    const state = createState(parseDocument("Antes meio depois"));
    const captured = { selection: select([0, 6], [0, 10]), text: "meio" };
    const next = replaceCapturedRange(state, captured, "primeiro\n\nsegundo");
    expect(next).not.toBeNull();
    const out = serializeDocument(next!.doc).trim();
    expect(out).toContain("primeiro");
    expect(out).toContain("segundo depois");
    expect(out).not.toContain("meio");
  });

  it("não aplica quando o texto mudou desde o pedido", () => {
    const state = createState(parseDocument("Olá mundo"));
    const captured = { selection: select([0, 4], [0, 9]), text: "outro" };
    expect(replaceCapturedRange(state, captured, "x")).toBeNull();
  });

  it("uma resposta vazia apaga o trecho", () => {
    const state = createState(parseDocument("Olá mundo"));
    const captured = { selection: select([0, 4], [0, 9]), text: "mundo" };
    const next = replaceCapturedRange(state, captured, "   ");
    expect(next).not.toBeNull();
    expect(serializeDocument(next!.doc).trim()).toBe("Olá");
  });

  it("tira a cerca de código da resposta", () => {
    expect(cleanSuggestion("```markdown\n**Oi**\n```")).toBe("**Oi**");
    expect(cleanSuggestion("  texto simples \n")).toBe("texto simples");
  });
});
