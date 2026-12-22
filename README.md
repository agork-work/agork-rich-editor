# @agork/rich-editor

Motor de edição de texto rico em React e TypeScript usado pelo **Agork Editor**. Construído com arquitetura própria — **sem TipTap nem ProseMirror** — com modelo de documentos baseado em blocos/runs e conversão bidirecional **Markdown ↔ modelo**.

---

## O que é o projeto

O `@agork/rich-editor` fornece um editor visual completo para documentos Markdown ricos, mantendo o formato Markdown como fonte de verdade. Ele foi desenhado para ser leve, previsível e extensível, permitindo integração tanto com barra de ferramentas configurável quanto com o menu de comandos `/` (slash menu).

### Principais recursos

- **Blocos estruturais**: parágrafos, títulos (`H1`–`H5`), listas (marcadores, numeradas e tarefas), citações, callouts, blocos de código, divisores e layouts em colunas (2 a 5 colunas).
- **Formatação inline**: negrito, itálico, sublinhado, tachado, código inline, destaque, subscrito, sobrescrito, equação inline, links e cor de texto.
- **Tabelas avançadas**: inserção, redimensionamento de linhas e colunas, mesclagem e separação de células.
- **Blocos atômicos**:
  - **Imagens com legenda**: largura ajustável, rotação, recorte interativo e modo card.
  - **Mídia e links embutidos**: YouTube, Vimeo, Spotify, SoundCloud, áudio/vídeo e sites.
  - **Botões**, **links para arquivos**, **equações LaTeX** e **lembretes** com alertas configuráveis (`ReminderBanner`, `ReminderSettings`).
- **Menu `/` e barra de ferramentas configurável**:
  - Catálogo unificado de comandos (`RICH_COMMANDS`).
  - Barra de ferramentas superior **opcional** e **configurável** por lista de comandos.
  - Menu `/` ativável ou desativável por prop (`slashMenu`).
- **Recursos extras**: índice lateral automático (`tableOfContents`), localizar e substituir, front matter e variáveis (`readVariables`, `writeVariables`, `resolveVariables`), e integração de sugestões com IA (`onAskAi`).

---

## Requisitos e instalação

- **React** `19.x` e **React DOM** `19.x` (`peerDependencies`).
- **Node.js** e **npm** para desenvolvimento e testes.

O pacote é consumido pelo GitHub como dependência `@agork/rich-editor`:

```json
{
  "dependencies": {
    "@agork/rich-editor": "github:agork-work/agork-rich-editor"
  }
}
```

---

## Como implementar

### Uso básico

```tsx
import { useState } from "react";
import { RichEditorView } from "@agork/rich-editor";

export function DocumentEditor() {
  const [markdown, setMarkdown] = useState("# Olá, mundo\n\nComece a escrever…");

  return (
    <RichEditorView
      value={markdown}
      onChange={setMarkdown}
      t={(pt) => pt}
    />
  );
}
```

### Configurando a barra de ferramentas e o comando `/`

A barra de ferramentas superior é **opcional** (desativada por padrão) e pode ser ligada com o conjunto padrão ou personalizada com exatamente os comandos que o usuário deseja carregar. O menu `/` também pode ser desativado de forma independente:

```tsx
import { RichEditorView, type RichCommandId } from "@agork/rich-editor";

const customToolbar: RichCommandId[] = [
  "undo",
  "redo",
  "bold",
  "italic",
  "heading-1",
  "heading-2",
  "list",
  "task",
  "code-block",
  "table",
  "image-caption",
  "emoji",
];

// 1) Barra padrão + menu "/" ativo
<RichEditorView value={md} onChange={setMd} toolbar={true} slashMenu={true} t={(pt) => pt} />

// 2) Barra customizada + menu "/" desativado
<RichEditorView value={md} onChange={setMd} toolbar={customToolbar} slashMenu={false} t={(pt) => pt} />

// 3) Sem barra superior (padrão) + apenas menu "/"
<RichEditorView value={md} onChange={setMd} toolbar={false} slashMenu={true} t={(pt) => pt} />
```

### Principais props de `RichEditorView`

| Prop | Tipo | Padrão | Descrição |
| --- | --- | --- | --- |
| `value` | `string` | — | Conteúdo Markdown atual do documento. |
| `onChange` | `(markdown: string) => void` | — | Callback chamado quando o documento muda. |
| `t` | `(pt: string, en: string) => string` | — | Função de tradução para rótulos da interface. |
| `toolbar` | `boolean \| readonly RichCommandId[]` | `false` | Habilita a barra superior (`true` para padrão ou lista customizada de IDs). |
| `slashMenu` | `boolean` | `true` | Habilita ou desativa o menu de comandos `/`. |
| `tableOfContents` | `boolean` | `true` | Exibe ou oculta o índice de títulos lateral. |
| `onReady` | `(editor: RichEditor) => void` | — | Recebe a instância imperativa do `RichEditor` ao montar. |
| `images` | `Array<{ relativePath: string; dataUrl: string }>` | `[]` | Imagens disponíveis no seletor de imagens do documento. |
| `listFiles` | `() => Promise<string[]>` | — | Lista de arquivos para autocomplete em blocos de link para arquivo. |
| `onOpenDocument` | `(path: string) => void` | — | Ação ao clicar em um bloco `docLink`. |
| `onOpenUrl` | `(url: string) => void` | — | Ação ao clicar em um bloco `button`. |
| `onAskAi` | `(request: AiEditRequest) => void` | — | Habilita o botão "Pedir à IA" na barra de seleção. |
| `reminderPrefs` | `ReminderPrefs` | `DEFAULT_REMINDER_PREFS` | Preferências visuais e sonoras dos lembretes. |

### Uso programático (API imperativa)

```ts
import {
  applyRichCommand,
  DEFAULT_TOOLBAR_ITEMS,
  RICH_COMMANDS,
  insertFigure,
  parseDocument,
  serializeDocument,
} from "@agork/rich-editor";

// Executar um comando em uma instância de RichEditor (obtida via onReady)
applyRichCommand("heading-2", editor);
applyRichCommand("table", editor);

// Inserir imagem diretamente
insertFigure(editor, "assets/diagrama.png", "Diagrama de arquitetura");

// Converter Markdown <-> modelo
const doc = parseDocument("# Título\n\nTexto");
const markdown = serializeDocument(doc);
```

---

## Arquitetura do projeto

```text
src/
├── index.ts            # Ponto de entrada e exports públicos
├── react.tsx           # Componente RichEditorView, barra configurável, menu "/" e alças
├── richCommands.ts     # Catálogo unificado de comandos (RICH_COMMANDS, applyRichCommand)
├── editor.ts           # Controlador RichEditor (estado, histórico, DOM e eventos)
├── model.ts            # Tipos do modelo de documento (Doc, TextBlock, Mark, Selection)
├── operations.ts       # Operações puras de edição (blocos, marcas, tabelas, busca, slashQuery)
├── document.ts         # Parse e serialização de documento completo
├── markdown.ts         # Regras de conversão Markdown
├── dom.ts              # Renderização e mapeamento posição <-> DOM
├── table.ts            # Geometria, mesclagem e manipulação de tabelas
├── atoms.ts            # Definições e serialização de blocos atômicos
├── actions.tsx         # ActionPanel (edição de blocos atômicos) e ReminderBanner
├── reminders.ts        # Preferências e alerta sonoro de lembretes
├── ReminderSettings.tsx# Painel de configuração de lembretes
├── embed.ts            # Detecção de URLs embutidas (YouTube, Vimeo, Spotify, etc.)
├── variables.ts        # Leitura, escrita e resolução de variáveis / front matter
├── aiEdit.ts           # Utilitários para substituição de trechos via IA
├── geometry.ts         # Cálculos geométricos (rotação/recorte de imagens)
├── text.ts             # Utilitários de texto e normalização
└── rich.css            # Estilos do editor, barras, menus e blocos
test/                   # Suíte de testes unitários e de integração (Vitest)
```

---

## Como contribuir

### 1. Configurar o ambiente local

```bash
git clone https://github.com/agork-work/agork-rich-editor.git
cd agork-rich-editor
npm install
```

### 2. Rodar testes e verificação de tipos

Antes de abrir um Pull Request, garanta que a checagem de tipos e os testes estejam passando:

```bash
npm run typecheck
npm test
```

Para rodar um arquivo de teste específico durante o desenvolvimento:

```bash
npx vitest run test/commands-toolbar.test.ts
```

### 3. Boas práticas para contribuições

- **Fonte única de comandos**: ao adicionar um novo recurso de edição, registre-o em `src/richCommands.ts` (`RICH_COMMANDS`) para que fique automaticamente disponível para `applyRichCommand`, barra de ferramentas configurável e menu `/`.
- **Operações puras**: mantenha transformações de estado em `src/operations.ts` (ou módulos dedicados como `table.ts` e `variables.ts`) para facilitar testes isolados sem depender de DOM.
- **Testes obrigatórios**: toda nova funcionalidade ou correção de bug deve vir acompanhada de testes em `test/`.
- **Commits e PRs**: crie uma branch descritiva (`feat/...`, `fix/...`, `docs/...`), faça commits objetivos e descreva claramente no PR o problema resolvido e como testar.
