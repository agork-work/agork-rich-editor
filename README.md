# agork-rich-editor

Motor de edição de texto usado pelo Agork Editor. Editor próprio em React, sem TipTap nem ProseMirror.

Exporta `RichEditorView` (componente React), `RichEditor` (controlador), conversão Markdown ↔ modelo e
funções de comando (tabelas, imagens, links, variáveis, sugestões de IA).

## Uso

```bash
npm install
npm test
npm run typecheck
```

O app consome esta lib pelo GitHub, como dependência `@agork/rich-editor`.
