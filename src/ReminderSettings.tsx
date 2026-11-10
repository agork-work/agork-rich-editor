import { useEffect, useRef, useState, type CSSProperties } from "react";
import { BUILTIN_SOUNDS, REMINDER_COLORS, REMINDER_FONTS, playReminderSound, soundFileError, type ReminderPrefs, type ReminderSound } from "./reminders";

// Aba "Lembretes" das configurações: seções de estilo, fonte e cor, e som (com importação).
// A cada alteração, uma prévia do lembrete e uma mensagem mostram o resultado na hora.

type Translate = (portuguese: string, english: string) => string;

function soundLabel(sound: ReminderSound, t: Translate): string {
  if (sound.kind === "none") return t("sem som", "no sound");
  if (sound.kind === "custom") return sound.name;
  return BUILTIN_SOUNDS.find((item) => item.id === sound.id)?.label ?? sound.id;
}

export function ReminderSettings({ prefs, onChange, t }: { prefs: ReminderPrefs; onChange: (next: ReminderPrefs) => void; t: Translate }) {
  const [soundError, setSoundError] = useState("");
  const [notice, setNotice] = useState("");
  const noticeTimer = useRef<number | null>(null);
  const soundValue = prefs.sound.kind === "builtin" ? `builtin:${prefs.sound.id}` : prefs.sound.kind;

  // Cada alteração grava, atualiza a prévia e mostra uma mensagem por alguns segundos.
  const change = (next: ReminderPrefs, what: string) => {
    onChange(next);
    setNotice(what);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(""), 3000);
  };
  useEffect(() => () => {
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
  }, []);

  const styleName = (style: ReminderPrefs["style"]) => (style === "card" ? t("card", "card") : t("linha", "line"));
  const fontName = (font: string) => REMINDER_FONTS.find((item) => item.value === font)?.label ?? t("padrão", "default");

  const setStyle = (style: ReminderPrefs["style"]) => change({ ...prefs, style }, t(`Estilo: ${style === "card" ? "card" : "linha"}`, `Style: ${style === "card" ? "card" : "line"}`));
  const setFont = (font: string) => change({ ...prefs, font }, t(`Fonte: ${fontName(font)}`, `Font: ${fontName(font)}`));
  const setColor = (color: string) => change({ ...prefs, color }, t("Cor atualizada", "Color updated"));
  const setSound = (sound: ReminderSound) => change({ ...prefs, sound }, t(`Som: ${soundLabel(sound, t)}`, `Sound: ${soundLabel(sound, t)}`));

  const importSound = (file?: File) => {
    setSoundError("");
    if (!file) return;
    const error = soundFileError(file);
    if (error) {
      setSoundError(t(error, "Choose an audio file (MP3, WAV, M4A, OGG or AAC), up to 500 KB."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string" || !reader.result.startsWith("data:audio/")) {
        setSoundError(t("Não foi possível ler esse arquivo.", "Could not read this file."));
        return;
      }
      setSound({ kind: "custom", name: file.name, dataUrl: reader.result });
    };
    reader.onerror = () => setSoundError(t("Não foi possível ler esse arquivo.", "Could not read this file."));
    reader.readAsDataURL(file);
  };

  const previewStyle = { "--rich-reminder-font": prefs.font || "inherit", "--rich-reminder-color": prefs.color } as CSSProperties;

  return (
    <div className="reminder-settings">
      <section className="reminder-section">
        <h4>{t("Prévia", "Preview")}</h4>
        <div className="rich-editor-layout reminder-preview" data-reminder-style={prefs.style} style={previewStyle}>
          <div className="rich-atom rich-atom-reminder" role="img" aria-label={t("Exemplo de lembrete", "Reminder example")}>
            <span className="rich-reminder-icon">⏰</span>
            <span className="rich-reminder-message">{t("Revisar o relatório", "Review the report")}</span>
            <span className="rich-reminder-date">2026-11-20 09:30</span>
          </div>
        </div>
        {notice && <p className="reminder-notice" role="status">✓ {notice}</p>}
      </section>

      <section className="reminder-section">
        <h4>{t("Estilo", "Style")}</h4>
        <div className="reminder-segmented" role="group" aria-label={t("Estilo do lembrete", "Reminder style")}>
          <button type="button" aria-pressed={prefs.style === "card"} onClick={() => setStyle("card")}>{t("Card", "Card")}</button>
          <button type="button" aria-pressed={prefs.style === "inline"} onClick={() => setStyle("inline")}>{t("Linha", "Line")}</button>
        </div>
        <p className="reminder-hint">{t(`O lembrete aparece como ${styleName(prefs.style)} no documento.`, `Reminders appear as a ${styleName(prefs.style)} in the document.`)}</p>
      </section>

      <section className="reminder-section">
        <h4>{t("Fonte e cor", "Font and color")}</h4>
        <div className="reminder-field">
          <label htmlFor="reminder-font">{t("Fonte", "Font")}</label>
          <select id="reminder-font" value={prefs.font} onChange={(event) => setFont(event.currentTarget.value)}>
            {REMINDER_FONTS.map((font) => (
              <option key={font.value} value={font.value}>{t(font.label, font.value || "Document default")}</option>
            ))}
          </select>
        </div>
        <div className="reminder-field">
          <span>{t("Cor", "Color")}</span>
          <div className="reminder-swatches">
            {REMINDER_COLORS.map((color) => (
              <button key={color} type="button" className="reminder-color" aria-label={color} aria-pressed={prefs.color === color} style={{ background: color }} onClick={() => setColor(color)} />
            ))}
            <input type="color" aria-label={t("Outra cor", "Other color")} value={prefs.color} onChange={(event) => setColor(event.currentTarget.value)} />
          </div>
        </div>
      </section>

      <section className="reminder-section">
        <h4>{t("Som", "Sound")}</h4>
        <div className="reminder-field">
          <label htmlFor="reminder-sound">{t("Toque", "Tone")}</label>
          <div className="reminder-row">
            <select
              id="reminder-sound"
              value={soundValue}
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (value.startsWith("builtin:")) setSound({ kind: "builtin", id: value.slice("builtin:".length) });
                else if (value === "none") setSound({ kind: "none" });
              }}
            >
              {BUILTIN_SOUNDS.map((sound) => (
                <option key={sound.id} value={`builtin:${sound.id}`}>{t(sound.label, sound.id)}</option>
              ))}
              <option value="none">{t("Sem som", "No sound")}</option>
              {prefs.sound.kind === "custom" && <option value="custom">{prefs.sound.name}</option>}
            </select>
            <button type="button" className="reminder-button" disabled={prefs.sound.kind === "none"} onClick={() => playReminderSound(prefs.sound)}>{t("Ouvir", "Play")}</button>
          </div>
        </div>
        <div className="reminder-field">
          <span>{t("Arquivo próprio", "Own file")}</span>
          <div className="reminder-row">
            <label className="reminder-button">
              {t("Importar som…", "Import sound…")}
              <input type="file" accept="audio/*" hidden onChange={(event) => { importSound(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
            </label>
            {prefs.sound.kind === "custom" && <button type="button" className="reminder-button" onClick={() => setSound({ kind: "builtin", id: "chime" })}>{t("Remover", "Remove")}</button>}
          </div>
          <p className="reminder-hint">{t("Até 500 KB. MP3, WAV, M4A, OGG ou AAC.", "Up to 500 KB. MP3, WAV, M4A, OGG or AAC.")}</p>
          {soundError && <p className="reminder-error" role="alert">{soundError}</p>}
        </div>
      </section>
    </div>
  );
}
