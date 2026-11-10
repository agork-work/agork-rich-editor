// Texto sem acentos e em minúsculas, para buscas (ex.: menu "/": 'tit' encontra 'Título').
export function foldText(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
}
