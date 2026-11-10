// Variáveis do documento. Os valores moram no front matter, num bloco `variables:` com um item por
// linha (dois espaços, `nome: valor`). No texto, `{{nome}}` é uma referência: o editor mostra o valor
// ao lado do nome, e mudar o valor atualiza o documento inteiro sem alterar o texto gravado.

const FRONT = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
export const VARIABLE_NAME = /^[\p{L}\p{N}_-]+$/u;
export const VARIABLE_TOKEN = /\{\{\s*([\p{L}\p{N}_-]+)\s*\}\}/gu;

// Um bloco entre `---` só é front matter se parece YAML (chaves `nome:`, itens indentados ou `- item`).
// Assim uma régua horizontal (`---`) com texto entre duas réguas não some do editor.
function frontMatchOf(markdown: string): RegExpMatchArray | null {
  const match = markdown.match(FRONT);
  if (!match) return null;
  const lines = match[1].split(/\r?\n/).filter((line) => line.trim());
  if (!lines.some((line) => /^[\p{L}\p{N}_-]+:/u.test(line))) return null;
  const yamlLike = lines.every((line) => /^(\s|[\p{L}\p{N}_-]+:|-\s|#)/u.test(line));
  return yamlLike ? match : null;
}

export function splitFrontMatter(markdown: string): { front: string; body: string } {
  const match = frontMatchOf(markdown);
  return match ? { front: match[0], body: markdown.slice(match[0].length) } : { front: "", body: markdown };
}

// Valores das variáveis lidos do front matter. Linhas fora do bloco `variables:` são ignoradas.
export function readVariables(markdown: string): Record<string, string> {
  const match = frontMatchOf(markdown);
  if (!match) return {};
  const values: Record<string, string> = {};
  let inside = false;
  for (const line of match[1].split(/\r?\n/)) {
    if (/^variables:\s*$/.test(line)) { inside = true; continue; }
    if (!inside) continue;
    const item = line.match(/^\s+([^:\s][^:]*?):\s?(.*)$/);
    if (!item) { if (line.trim() && !/^\s/.test(line)) inside = false; continue; }
    values[item[1].trim()] = item[2].trim();
  }
  return values;
}

// Grava as variáveis no front matter, mantendo as outras chaves. Vazio remove o bloco.
export function writeVariables(markdown: string, values: Record<string, string>): string {
  const clean = Object.entries(values)
    .map(([name, value]) => [name.trim(), value.replace(/[\r\n]+/g, " ").trim()] as const)
    .filter(([name]) => VARIABLE_NAME.test(name));
  const match = frontMatchOf(markdown);
  const keep: string[] = [];
  if (match) {
    let skipping = false;
    for (const line of match[1].split(/\r?\n/)) {
      if (/^variables:\s*$/.test(line)) { skipping = true; continue; }
      if (skipping && (/^\s/.test(line) || !line.trim())) continue;
      skipping = false;
      keep.push(line);
    }
  }
  while (keep.length && !keep[keep.length - 1].trim()) keep.pop();
  if (clean.length) keep.push("variables:", ...clean.map(([name, value]) => `  ${name}: ${value}`));
  const body = match ? markdown.slice(match[0].length) : markdown;
  if (!keep.length) return body;
  return `---\n${keep.join("\n")}\n---\n${body}`;
}

// Substitui `{{nome}}` pelo valor (para exportar ou criar documentos). Nomes desconhecidos ficam como estão.
export function resolveVariables(text: string, values: Record<string, string>): string {
  return text.replace(VARIABLE_TOKEN, (token, name: string) => (name in values ? values[name] : token));
}
