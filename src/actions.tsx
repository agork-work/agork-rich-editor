import { useEffect, useRef, useState } from "react";
import type { RichEditor } from "./editor";
import { setAtomAttrs } from "./operations";
import type { TextBlock } from "./model";
import { playReminderSound, type ReminderPrefs } from "./reminders";

// Blocos de ação: painel de edição (botão, link para arquivo, lembrete) e aviso dos lembretes vencidos.

type Translate = (portuguese: string, english: string) => string;
type Due = { key: string; at: string; message: string };

// Milissegundos de uma data local (YYYY-MM-DDTHH:mm), ou null se inválida.
const reminderTime = (at: string): number | null => {
  const time = new Date(at).getTime();
  return Number.isNaN(time) ? null : time;
};

// Painel do bloco de ação: edita um rascunho e só grava ao clicar em "Aplicar".
// Esc cancela; clicar fora também fecha. Assim a digitação não mexe no documento a cada tecla.
export function ActionPanel({
  editor,
  block,
  top,
  left,
  t,
  onClose,
  listFiles,
}: {
  editor: RichEditor;
  block: number;
  top: number;
  left: number;
  t: Translate;
  onClose: () => void;
  listFiles?: () => Promise<string[]>;
}) {
  const current = editor.state.doc.blocks[block] as TextBlock | undefined;
  const atom = current?.atom;
  const [draft, setDraft] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(atom?.attrs ?? {})) out[key] = value == null ? "" : String(value);
    return out;
  });
  const [files, setFiles] = useState<string[]>([]);
  const panel = useRef<HTMLDivElement>(null);

  // Lista de arquivos do projeto (para o autocomplete do campo de arquivo).
  useEffect(() => {
    if (!listFiles) return;
    listFiles().then(setFiles).catch(() => setFiles([]));
  }, [listFiles]);

  // Clique fora do painel fecha sem gravar.
  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (panel.current && event.target instanceof Node && !panel.current.contains(event.target)) onClose();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [onClose]);

  if (!atom || (atom.type !== "button" && atom.type !== "docLink" && atom.type !== "reminder" && atom.type !== "math")) return null;

  const apply = () => {
    const patch: Record<string, string> = {};
    for (const [key, value] of Object.entries(draft)) patch[key] = value;
    editor.dispatch(setAtomAttrs(editor.state, block, patch));
    onClose();
  };
  const onKey = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      apply();
    }
  };
  const field = (key: string, label: string, props: Record<string, unknown> = {}) => (
    <label>
      {label}
      <input value={draft[key] ?? ""} onChange={(event) => setDraft({ ...draft, [key]: event.currentTarget.value })} {...props} />
    </label>
  );

  return (
    <div ref={panel} className="rich-action-panel" role="dialog" aria-label={t("Editar bloco", "Edit block")} onKeyDown={onKey} style={{ position: "fixed", top, left }}>
      {atom.type === "button" && (
        <>
          {field("label", t("Texto", "Text"))}
          {field("href", t("Endereço", "Address"), { placeholder: "https://" })}
        </>
      )}
      {atom.type === "docLink" && (
        <>
          {field("label", t("Texto", "Text"))}
          {field("path", t("Arquivo", "File"), { placeholder: "notas/ideias.md", list: "rich-project-files", autoFocus: false })}
          <datalist id="rich-project-files">
            {files.map((file) => (
              <option key={file} value={file} />
            ))}
          </datalist>
        </>
      )}
      {atom.type === "reminder" && (
        <>
          {field("at", t("Data e hora", "Date and time"), { type: "datetime-local" })}
          {field("message", t("Título", "Title"))}
          {field("emoji", t("Emoji", "Emoji"), { maxLength: 8 })}
        </>
      )}
      {atom.type === "math" && field("latex", t("Equação (LaTeX)", "Equation (LaTeX)"), { autoFocus: true })}
      <div className="rich-action-buttons">
        <button type="button" onClick={onClose}>{t("Cancelar", "Cancel")}</button>
        <button type="button" className="rich-action-apply" onClick={apply}>{t("Aplicar", "Apply")}</button>
      </div>
    </div>
  );
}

// Aviso dos lembretes vencidos. Verifica a cada 30 s; cada lembrete avisa uma vez por sessão.
export function ReminderBanner({ editor, t, prefs }: { editor: RichEditor | null; t: Translate; prefs: ReminderPrefs }) {
  const [due, setDue] = useState<Due[]>([]);
  const fired = useRef(new Set<string>());
  // Preferências atuais, sem reiniciar o temporizador a cada mudança.
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  useEffect(() => {
    if (!editor) return;
    const check = () => {
      const now = Date.now();
      const found: Due[] = [];
      for (const block of editor.state.doc.blocks) {
        if (block.atom?.type !== "reminder") continue;
        const at = String(block.atom.attrs.at ?? "");
        const message = String(block.atom.attrs.message ?? "");
        const time = reminderTime(at);
        const key = `${at}|${message}`;
        if (time !== null && time <= now && !fired.current.has(key)) found.push({ key, at, message });
      }
      if (found.length) {
        found.forEach((item) => fired.current.add(item.key));
        setDue((current) => [...current, ...found]);
        playReminderSound(prefsRef.current.sound);
      }
    };
    check();
    const timer = window.setInterval(check, 30_000);
    return () => window.clearInterval(timer);
  }, [editor]);

  if (due.length === 0) return null;
  return (
    <div className="rich-reminder-banner" role="status" data-reminder-style={prefs.style} style={{ "--rich-reminder-font": prefs.font || "inherit", "--rich-reminder-color": prefs.color } as React.CSSProperties}>
      {due.map((item) => (
        <div key={item.key} className="rich-reminder-item">
          <span className="rich-reminder-icon">⏰</span>
          <span className="rich-reminder-message">{item.message}</span>
          <span className="rich-reminder-date">{item.at.replace("T", " ")}</span>
          <button type="button" aria-label={t("Dispensar", "Dismiss")} onClick={() => setDue((current) => current.filter((entry) => entry.key !== item.key))}>×</button>
        </div>
      ))}
    </div>
  );
}
