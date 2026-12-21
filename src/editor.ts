import { renderDoc, domToPosition, positionToDom, setImageSource, htmlOfDoc } from "./dom";
import { parseDocument, serializeDocument } from "./document";
import { blockText, createState, isCollapsed, orderedRange, sliceRuns, type Doc, type EditorState, type Selection, type TextBlock } from "./model";
import { applyMarkdownShortcut, deleteBackward, deleteForward, deleteToLineStart, indentListItem, insertBlocks, insertText, redo, selectAll, splitBlock, toggleMark, undo } from "./operations";

// Controlador da edição. O navegador cuida só do caret e da seleção; o texto é sempre do modelo.
// Eventos `beforeinput` são cancelados e viram operações; depois o DOM é redesenhado.

type Listener = (state: EditorState) => void;

export class RichEditor {
  state: EditorState;
  private root: HTMLElement | null = null;
  private variables: Record<string, string> = {};
  private listeners = new Set<Listener>();
  // Composição de teclado (acentos, IME): o texto final entra só no fim da composição.
  private composed: string | null = null;
  // Composição (IME de chinês/japonês e acentos em tecla morta): enquanto ela dura, a seleção do
  // navegador inclui o texto em formação, então a seleção do modelo fica congelada até o fim.
  private composing = false;
  private compositionSelection: Selection | null = null;

  constructor(markdown = "") {
    this.state = createState(parseDocument(markdown));
  }

  mount(root: HTMLElement): void {
    this.root = root;
    root.contentEditable = "true";
    root.setAttribute("role", "textbox");
    root.setAttribute("aria-multiline", "true");
    root.addEventListener("beforeinput", this.onBeforeInput);
    root.addEventListener("keydown", this.onKeyDown);
    root.addEventListener("copy", this.onCopy);
    root.addEventListener("paste", this.onPaste);
    root.addEventListener("compositionstart", this.onCompositionStart);
    root.addEventListener("compositionend", this.onCompositionEnd);
    document.addEventListener("selectionchange", this.onSelectionChange);
    this.render();
  }

  destroy(): void {
    if (this.root) {
      this.root.removeEventListener("beforeinput", this.onBeforeInput);
      this.root.removeEventListener("keydown", this.onKeyDown);
      this.root.removeEventListener("copy", this.onCopy);
      this.root.removeEventListener("paste", this.onPaste);
      this.root.removeEventListener("compositionstart", this.onCompositionStart);
      this.root.removeEventListener("compositionend", this.onCompositionEnd);
    }
    document.removeEventListener("selectionchange", this.onSelectionChange);
    this.root = null;
    this.listeners.clear();
  }

  // Estado para o app (equivale ao que o modo visual antigo expunha).
  get isDestroyed(): boolean {
    return this.root === null;
  }

  get isFocused(): boolean {
    return this.root !== null && document.activeElement === this.root;
  }

  get dom(): HTMLElement | null {
    return this.root;
  }

  contains(node: EventTarget | null): boolean {
    return this.root !== null && node instanceof Node && this.root.contains(node);
  }

  // Captura o cursor/trecho do DOM antes de um comando disparado fora da área editável
  // (por exemplo, pela barra de ferramentas).
  syncSelection(): void {
    this.onSelectionChange();
  }

  undo(): void {
    this.dispatch(undo(this.state));
  }

  redo(): void {
    this.dispatch(redo(this.state));
  }

  // Resolve caminhos de imagem para o endereço exibido (ex.: dataUrl da pasta de imagens).
  setImageResolver(resolve: (source: string) => string): void {
    setImageSource(resolve);
    this.render();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // Troca o conteúdo inteiro (ex.: arquivo aberto de novo). Não entra no histórico.
  load(markdown: string): void {
    this.state = createState(parseDocument(markdown));
    this.render();
  }

  markdown(): string {
    return serializeDocument(this.state.doc);
  }

  // Aplica uma operação, redesenha e avisa quem está escutando.
  // Valores das variáveis: só mudam a exibição de `{{nome}}`; o texto gravado não muda.
  setVariables(values: Record<string, string>): void {
    this.variables = values;
    this.render();
  }

  dispatch(next: EditorState): void {
    this.state = next;
    this.render();
    this.listeners.forEach((listener) => listener(this.state));
  }

  private render(): void {
    if (!this.root) return;
    // Redesenhar não pode mudar a rolagem: o usuário continua onde estava.
    const scroller = this.root.closest<HTMLElement>(".rich-editor-wrap");
    const top = scroller?.scrollTop ?? 0;
    renderDoc(this.root, this.state.doc, this.variables);
    this.placeCaret();
    if (scroller) scroller.scrollTop = top;
  }

  // Coloca a seleção do navegador de acordo com o modelo.
  private placeCaret(): void {
    if (!this.root) return;
    const selection = document.getSelection();
    if (!selection) return;
    const anchor = positionToDom(this.root, this.state.selection.anchor);
    const focus = positionToDom(this.root, this.state.selection.focus);
    if (!anchor || !focus) return;
    // Campo de formulário fora do editor (ex.: painel de um bloco) mantém o foco.
    const active = this.root.ownerDocument.activeElement;
    const typing = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement;
    if (typing && !this.root.contains(active)) return;
    if (active !== this.root) this.root.focus({ preventScroll: true });
    const range = document.createRange();
    range.setStart(anchor.node, anchor.offset);
    range.setEnd(focus.node, focus.offset);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  // Lê a seleção do navegador para o modelo, sem redesenhar (é só um espelho).
  private onSelectionChange = (): void => {
    if (!this.root || this.composing) return;
    const selection = document.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    if (!this.root.contains(selection.anchorNode) || !this.root.contains(selection.focusNode)) return;
    const anchor = domToPosition(this.root, selection.anchorNode as Node, selection.anchorOffset);
    const focus = domToPosition(this.root, selection.focusNode as Node, selection.focusOffset);
    if (!anchor || !focus) return;
    const next: Selection = { anchor, focus };
    const same = (a: Selection["anchor"], b: Selection["anchor"]) => a.block === b.block && a.offset === b.offset;
    // Só um caret realmente movido encerra o grupo de digitação (o espelho do próprio render não conta).
    const moved = !same(next.anchor, this.state.selection.anchor) || !same(next.focus, this.state.selection.focus);
    this.state = { ...this.state, selection: next, coalesce: moved ? false : this.state.coalesce };
  };

  private onBeforeInput = (event: Event): void => {
    const input = event as InputEvent;
    // Durante a composição (acentos com tecla morta, IME) o navegador monta o texto no DOM.
    // Cancelar aqui quebra o acento; o texto final entra em compositionend.
    if (input.isComposing || input.inputType === "insertCompositionText") return;
    input.preventDefault();
    const data = input.data ?? input.dataTransfer?.getData("text/plain") ?? "";
    switch (input.inputType) {
      case "insertText":
      case "insertReplacementText":
        // Texto que chega logo depois da composição já foi inserido em compositionend.
        if (this.composed !== null && data === this.composed) return;
        if (data) {
          this.dispatch(insertText(this.state, data));
          if (data === " ") this.dispatch(applyMarkdownShortcut(this.state));
        }
        return;
      case "insertParagraph":
      case "insertLineBreak":
        this.dispatch(splitBlock(this.state));
        return;
      case "deleteContentBackward":
      case "deleteWordBackward":
      case "deleteSoftLineBackward":
      case "deleteByCut":
        this.dispatch(deleteBackward(this.state));
        return;
      case "deleteContentForward":
      case "deleteWordForward":
      case "deleteSoftLineForward":
        this.dispatch(deleteForward(this.state));
        return;
      case "historyUndo":
        this.dispatch(undo(this.state));
        return;
      case "historyRedo":
        this.dispatch(redo(this.state));
        return;
      case "formatBold":
        this.dispatch(toggleMark(this.state, { type: "bold" }));
        return;
      case "formatItalic":
        this.dispatch(toggleMark(this.state, { type: "italic" }));
        return;
      case "formatUnderline":
        this.dispatch(toggleMark(this.state, { type: "underline" }));
        return;
      default:
        return;
    }
  };

  // Atalhos que o navegador não manda como beforeinput (ex.: Cmd+Z em alguns casos).
  private onKeyDown = (event: KeyboardEvent): void => {
    // Tab em item de lista cria subitem (Shift+Tab sobe); em outros blocos o Tab segue o normal.
    if (event.key === "Tab") {
      const next = indentListItem(this.state, event.shiftKey);
      if (next) {
        event.preventDefault();
        this.dispatch(next);
      }
      return;
    }
    const mod = event.metaKey || event.ctrlKey;
    if (!mod) return;
    const key = event.key.toLowerCase();
    if (key === "a" && !event.shiftKey) { event.preventDefault(); this.dispatch(selectAll(this.state)); return; }
    if (event.key === "Backspace") { event.preventDefault(); this.dispatch(deleteToLineStart(this.state)); return; }
    // Atalhos de formato: o navegador não os entrega como beforeinput no app.
    const format: Record<string, "bold" | "italic" | "underline"> = { b: "bold", i: "italic", u: "underline" };
    if (format[key] && !event.shiftKey) {
      event.preventDefault();
      this.dispatch(toggleMark(this.state, { type: format[key] }));
      return;
    }
    if (key === "z" && !event.shiftKey) { event.preventDefault(); this.dispatch(undo(this.state)); }
    else if ((key === "z" && event.shiftKey) || key === "y") { event.preventDefault(); this.dispatch(redo(this.state)); }
  };

  private onCompositionStart = (): void => {
    this.composing = true;
    this.compositionSelection = this.state.selection;
  };

  private onCompositionEnd = (event: Event): void => {
    const data = (event as CompositionEvent).data;
    this.composing = false;
    // Volta à seleção de antes da composição: o texto final entra onde o usuário estava digitando.
    if (this.compositionSelection) this.state = { ...this.state, selection: this.compositionSelection };
    this.compositionSelection = null;
    if (!data) {
      this.render();
      return;
    }
    this.composed = data;
    this.dispatch(insertText(this.state, data));
    // O navegador pode mandar o mesmo texto logo em seguida; ignora essa repetição.
    window.setTimeout(() => { this.composed = null; }, 0);
  };

  // Copiar: envia Markdown limpo em text/plain e HTML semântico sem cores/fontes inline em text/html.
  private onCopy = (event: ClipboardEvent): void => {
    this.syncSelection();
    if (isCollapsed(this.state.selection) || !event.clipboardData) return;
    const { start, end } = orderedRange(this.state.selection);
    const slice = selectedDoc(this.state.doc, start, end);
    const singleCode = start.block === end.block && slice.blocks.length === 1 && slice.blocks[0].kind === "code";
    const plain = singleCode ? blockText(slice.blocks[0]) : serializeDocument(slice);
    const html = cleanHtmlForCopy(htmlOfDoc(slice));
    event.clipboardData.setData("text/plain", plain);
    event.clipboardData.setData("text/html", html);
    event.preventDefault();
  };

  // Colar texto: cada linha vira um parágrafo, sem formatação do que foi copiado.
  private onPaste = (event: ClipboardEvent): void => {
    const text = event.clipboardData?.getData("text/plain");
    if (text === undefined) return;
    event.preventDefault();
    this.pasteText(text);
  };

  // Cola um texto no cursor (também usado pelo menu do botão direito).
  pasteText(text: string): void {
    const current = this.state.doc.blocks[this.state.selection.anchor.block];
    if (current?.kind === "code") {
      this.dispatch(insertText(this.state, text.replace(/\r\n?/g, "\n")));
      return;
    }
    // Texto com sintaxe de Markdown (ex.: copiado de um bloco do próprio editor) vira blocos com formato.
    if (looksLikeMarkdown(text)) {
      this.dispatch(insertBlocks(this.state, parseDocument(text).blocks));
      return;
    }
    const lines = text.split(/\r?\n/);
    let state = this.state;
    lines.forEach((line, index) => {
      if (index > 0) state = splitBlock(state);
      if (line) state = insertText(state, line);
    });
    this.dispatch(state);
  }
}

// Texto que parece Markdown: títulos, listas, citações, tabelas, negrito, links e blocos de ação.
export function looksLikeMarkdown(text: string): boolean {
  return /(\*\*|~~|`|\]\(|^#{1,5} |^[-*] |^\d+\. |^> |^\| |<div|<figure|<u>|<mark>|^\$\$)/m.test(text);
}

function selectedDoc(doc: Doc, start: { block: number; offset: number }, end: { block: number; offset: number }): Doc {
  const blocks: TextBlock[] = [];
  for (let i = start.block; i <= end.block && i < doc.blocks.length; i += 1) {
    const block = doc.blocks[i];
    const from = i === start.block ? start.offset : 0;
    const to = i === end.block ? end.offset : blockText(block).length;
    blocks.push({ ...block, runs: sliceRuns(block.runs, from, to) });
  }
  return { blocks: blocks.length ? blocks : [{ kind: "paragraph", runs: [] }] };
}

function cleanHtmlForCopy(html: string): string {
  const box = document.createElement("div");
  box.innerHTML = html;
  for (const el of box.querySelectorAll("*")) {
    el.removeAttribute("style");
    el.removeAttribute("class");
    el.removeAttribute("data-block");
    el.removeAttribute("contenteditable");
  }
  return box.innerHTML;
}
