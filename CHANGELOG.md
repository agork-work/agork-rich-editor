# Changelog — agork-rich-editor

Todas as alterações relevantes do **@agork/rich-editor** são registradas neste arquivo.

## [v0.1.0] - 2026-12-21

### Adicionado
- Versão inicial oficial na organização `agork-work` (`https://github.com/agork-work/agork-rich-editor`).
- Suporte a bloco de código (`kind: "code"`, comando `code-block`, cercas Markdown ```` ``` ````, renderização `<pre>` com `Fira Mono`).
- Quebra de linha (`\n`) dentro de blocos de código ao pressionar Enter e colagem multilinha literal.
- Handler `onCopy` com Markdown limpo em `text/plain` e HTML semântico sem estilos inline em `text/html`.

### Alterado
- Espaçamento padrão entre linhas/parágrafos (`margin: 0` em `.rich-editor > p`).
