import type { TextBlock } from "./model";

// Blocos atômicos em Markdown + HTML. Cada um tem uma forma própria e volta igual na leitura.
// Equação é sempre um bloco de exibição ($$…$$ numa linha); equação dentro de um parágrafo ainda não existe.

type Atom = NonNullable<TextBlock["atom"]>;

const esc = (value: unknown) => String(value ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const text = (value: unknown) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function serializeAtom(atom: Atom): string {
  const a = atom.attrs;
  switch (atom.type) {
    case "figure":
      return `<figure class="${a.card ? "markdown-figure markdown-figure-card" : "markdown-figure"}"${a.hideCaption ? ' data-caption-hidden="1"' : ""}><img src="${esc(a.src)}" alt="${esc(a.alt)}"${figureStyleAttr(a)}><figcaption>${text(a.caption)}</figcaption></figure>`;
    case "button":
      return `<div class="markdown-button" data-href="${esc(a.href)}">${text(a.label)}</div>`;
    case "docLink":
      return `<div class="markdown-doc-link" data-path="${esc(a.path)}">${text(a.label)}</div>`;
    case "reminder":
      return `<div class="markdown-reminder"${a.emoji ? ` data-emoji="${esc(a.emoji)}"` : ""} data-at="${esc(a.at)}">${text(a.message)}</div>`;
    case "math":
      return `$$${String(a.latex ?? "")}$$`;
    case "embed":
      return `<div class="markdown-embed" data-kind="${esc(a.kind || "auto")}" data-url="${esc(a.url)}">${text(a.url)}</div>`;
  }
}

const unescape = (value: string) => value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

function atomBlock(atom: Atom): TextBlock {
  return { kind: "atom", runs: [], atom };
}

// Lê um trecho que é um bloco atômico; null se não for.
export function parseAtom(chunk: string): TextBlock | null {
  const trimmed = chunk.trim();
  const figure = trimmed.match(/^<figure class="([^"]*)"( data-caption-hidden="1")?><img src="([^"]*)" alt="([^"]*)"(?: style="([^"]*)")?><figcaption>([\s\S]*)<\/figcaption><\/figure>$/);
  if (figure) {
    const style = figure[5] ? unescape(figure[5]) : "";
    return atomBlock({
      type: "figure",
      attrs: {
        src: unescape(figure[3]),
        alt: unescape(figure[4]),
        caption: unescape(figure[6]),
        card: figure[1].includes("markdown-figure-card") ? "1" : null,
        hideCaption: figure[2] ? "1" : null,
        ...figureFromStyle(style),
      },
    });
  }
  const button = trimmed.match(/^<div class="markdown-button" data-href="([^"]*)">([\s\S]*)<\/div>$/);
  if (button) return atomBlock({ type: "button", attrs: { href: unescape(button[1]), label: unescape(button[2]) } });
  const doc = trimmed.match(/^<div class="markdown-doc-link" data-path="([^"]*)">([\s\S]*)<\/div>$/);
  if (doc) return atomBlock({ type: "docLink", attrs: { path: unescape(doc[1]), label: unescape(doc[2]) } });
  const reminder = trimmed.match(/^<div class="markdown-reminder" (?:data-emoji="([^"]*)" data-at="([^"]*)"|data-at="([^"]*)"(?: data-emoji="([^"]*)")?)>([\s\S]*)<\/div>$/);
  if (reminder) {
    const emoji = reminder[1] ?? reminder[4];
    const attrs: Record<string, string> = { at: unescape(reminder[2] ?? reminder[3]), message: unescape(reminder[5]) };
    if (emoji !== undefined) attrs.emoji = unescape(emoji);
    return atomBlock({ type: "reminder", attrs });
  }
  const embed = trimmed.match(/^<div class="markdown-embed" data-kind="([^"]*)" data-url="([^"]*)">([\s\S]*)<\/div>$/);
  if (embed) return atomBlock({ type: "embed", attrs: { kind: unescape(embed[1]), url: unescape(embed[2]) } });
  const math = trimmed.match(/^\$\$([^\n]*)\$\$$/);
  if (math) return atomBlock({ type: "math", attrs: { latex: math[1] } });
  return null;
}

// Estilo da imagem: largura, rotação e recorte. Recorte é "topo,direita,base,esquerda" em porcentagem.
export function figureCss(a: Atom["attrs"]): string {
  const parts: string[] = [];
  const width = Number(a.width);
  if (width) parts.push(`width: ${width}px`);
  const rotation = Number(a.rotation);
  if (rotation) parts.push(`transform: rotate(${rotation}deg)`);
  const crop = typeof a.crop === "string" ? a.crop.split(",").map(Number) : [];
  if (crop.length === 4 && crop.some((value) => value)) parts.push(`clip-path: inset(${crop[0]}% ${crop[1]}% ${crop[2]}% ${crop[3]}%)`);
  return parts.join("; ");
}

function figureStyleAttr(a: Atom["attrs"]): string {
  const css = figureCss(a);
  return css ? ` style="${esc(css)}"` : "";
}

function figureFromStyle(style: string): Atom["attrs"] {
  const width = style.match(/width:\s*([\d.]+)px/);
  const rotation = style.match(/rotate\((-?[\d.]+)deg\)/);
  const crop = style.match(/inset\(([\d.]+)% ([\d.]+)% ([\d.]+)% ([\d.]+)%\)/);
  return {
    width: width ? Number(width[1]) : null,
    rotation: rotation ? Number(rotation[1]) : 0,
    crop: crop ? [crop[1], crop[2], crop[3], crop[4]].join(",") : null,
  };
}
