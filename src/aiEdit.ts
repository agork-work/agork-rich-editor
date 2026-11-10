import { parseDocument } from "./document";
import { insertText, insertBlocks } from "./operations";
import { blockText, isCollapsed, orderedRange, type Doc, type EditorState, type Selection } from "./model";

// Sugestão de IA sobre o texto selecionado. O trecho é capturado no momento do pedido; a resposta só
// é aplicada se o texto desse trecho continuar igual. Assim a troca nunca cai em outro lugar.

export type AiSelection = { selection: Selection; text: string };

// Texto puro da seleção, um parágrafo por linha. Formatação não vai para o agente.
export function selectedPlainText(doc: Doc, selection: Selection): string {
  if (isCollapsed(selection)) return "";
  const { start, end } = orderedRange(selection);
  const lines: string[] = [];
  for (let index = start.block; index <= end.block; index += 1) {
    const text = blockText(doc.blocks[index]);
    const from = index === start.block ? start.offset : 0;
    const to = index === end.block ? end.offset : text.length;
    lines.push(text.slice(from, to));
  }
  return lines.join("\n");
}

// Remove a cerca de código que o modelo costuma pôr em volta da resposta.
export function cleanSuggestion(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```[^\n]*\n([\s\S]*?)\n?```$/);
  return (fenced ? fenced[1] : trimmed).trim();
}

// Troca o trecho capturado pela sugestão, numa única operação (um passo de desfazer).
// Devolve null quando o trecho já não é o mesmo.
export function replaceCapturedRange(state: EditorState, captured: AiSelection, replacement: string): EditorState | null {
  if (selectedPlainText(state.doc, captured.selection) !== captured.text) return null;
  const scoped: EditorState = { ...state, selection: captured.selection };
  if (!replacement.trim()) return insertText(scoped, "");
  const blocks = parseDocument(replacement).blocks;
  return insertBlocks(scoped, blocks);
}
