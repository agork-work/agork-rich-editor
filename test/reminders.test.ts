import { describe, expect, it } from "vitest";
import { DEFAULT_REMINDER_PREFS, MAX_SOUND_BYTES, sanitizeReminderPrefs, soundFileError } from "../src/reminders";

describe("rich-editor: preferências de lembrete", () => {
  it("sem dados válidos usa o padrão", () => {
    expect(sanitizeReminderPrefs(null)).toEqual(DEFAULT_REMINDER_PREFS);
    expect(sanitizeReminderPrefs({ style: "estranho", font: "Comic", color: "vermelho" })).toEqual(DEFAULT_REMINDER_PREFS);
  });

  it("mantém estilo, fonte e cor válidos", () => {
    const prefs = sanitizeReminderPrefs({ style: "inline", font: "Fira Mono", color: "#e5484d", sound: { kind: "none" } });
    expect(prefs).toEqual({ style: "inline", font: "Fira Mono", color: "#e5484d", sound: { kind: "none" } });
  });

  it("som importado só entra se for um áudio em data URL", () => {
    const ok = sanitizeReminderPrefs({ sound: { kind: "custom", name: "a.mp3", dataUrl: "data:audio/mpeg;base64,AAA" } });
    expect(ok.sound).toEqual({ kind: "custom", name: "a.mp3", dataUrl: "data:audio/mpeg;base64,AAA" });
    const bad = sanitizeReminderPrefs({ sound: { kind: "custom", name: "x", dataUrl: "javascript:alert(1)" } });
    expect(bad.sound).toEqual(DEFAULT_REMINDER_PREFS.sound);
  });

  it("recusa arquivo que não é áudio", () => {
    expect(soundFileError({ type: "image/png", size: 1000 })).not.toBeNull();
  });

  it("recusa áudio acima do limite de 500 KB", () => {
    expect(soundFileError({ type: "audio/mpeg", size: MAX_SOUND_BYTES + 1 })).not.toBeNull();
    expect(soundFileError({ type: "audio/mpeg", size: MAX_SOUND_BYTES })).toBeNull();
  });
});
