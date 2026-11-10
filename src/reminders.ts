// Preferências de lembrete: estilo (card ou linha), fonte, cor e som. Tudo validado antes de usar,
// porque vem do armazenamento local e de arquivos escolhidos pelo usuário.

export type ReminderSound =
  | { kind: "none" }
  | { kind: "builtin"; id: string }
  | { kind: "custom"; name: string; dataUrl: string };

export type ReminderPrefs = {
  style: "card" | "inline";
  font: string;
  color: string;
  sound: ReminderSound;
};

export const DEFAULT_REMINDER_PREFS: ReminderPrefs = {
  style: "card",
  font: "",
  color: "#3e63dd",
  sound: { kind: "builtin", id: "chime" },
};

export const REMINDER_FONTS: Array<{ value: string; label: string }> = [
  { value: "", label: "Padrão do documento" },
  { value: "Fira Sans", label: "Fira Sans" },
  { value: "Fira Mono", label: "Fira Mono" },
  { value: "Georgia", label: "Georgia" },
];

export const REMINDER_COLORS = ["#3e63dd", "#e5484d", "#46a758", "#f76b15", "#8e4ec6", "#d4a72c"];

export const BUILTIN_SOUNDS: Array<{ id: string; label: string }> = [
  { id: "chime", label: "Carrilhão" },
  { id: "bell", label: "Sino" },
  { id: "pulse", label: "Pulsos" },
];

// Limite do som importado: o arquivo fica guardado no navegador (localStorage), que tem pouco espaço.
export const MAX_SOUND_BYTES = 500 * 1024;
export const SOUND_TYPES = ["audio/mpeg", "audio/wav", "audio/x-wav", "audio/mp4", "audio/x-m4a", "audio/ogg", "audio/aac"];

// Mensagem de erro para um arquivo de som recusado, ou null se o arquivo serve.
export function soundFileError(file: { type: string; size: number }): string | null {
  if (!SOUND_TYPES.includes(file.type)) return "Escolha um arquivo de áudio (MP3, WAV, M4A, OGG ou AAC).";
  if (file.size > MAX_SOUND_BYTES) return "O som deve ter no máximo 500 KB.";
  return null;
}

// Converte um valor qualquer (ex.: JSON salvo) em preferências válidas.
export function sanitizeReminderPrefs(value: unknown): ReminderPrefs {
  const input = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const style = input.style === "inline" ? "inline" : "card";
  const font = REMINDER_FONTS.some((item) => item.value === input.font) ? (input.font as string) : "";
  const color = typeof input.color === "string" && /^#[0-9a-fA-F]{6}$/.test(input.color) ? input.color : DEFAULT_REMINDER_PREFS.color;
  return { style, font, color, sound: sanitizeSound(input.sound) };
}

function sanitizeSound(value: unknown): ReminderSound {
  const sound = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  if (sound.kind === "none") return { kind: "none" };
  if (sound.kind === "builtin" && BUILTIN_SOUNDS.some((item) => item.id === sound.id)) return { kind: "builtin", id: String(sound.id) };
  if (sound.kind === "custom" && typeof sound.dataUrl === "string" && sound.dataUrl.startsWith("data:audio/")) {
    return { kind: "custom", name: typeof sound.name === "string" ? sound.name : "som", dataUrl: sound.dataUrl };
  }
  return DEFAULT_REMINDER_PREFS.sound;
}

// Toca o som do lembrete. Sons embutidos são gerados com o Web Audio; sem suporte, fica silencioso.
export function playReminderSound(sound: ReminderSound): void {
  if (sound.kind === "none") return;
  if (sound.kind === "custom") {
    void new Audio(sound.dataUrl).play().catch(() => undefined);
    return;
  }
  const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return;
  const context = new Context();
  const notes: Record<string, Array<{ freq: number; at: number; length: number }>> = {
    chime: [{ freq: 880, at: 0, length: 0.5 }, { freq: 660, at: 0.45, length: 0.7 }],
    bell: [{ freq: 1046, at: 0, length: 1.4 }],
    pulse: [{ freq: 740, at: 0, length: 0.15 }, { freq: 740, at: 0.25, length: 0.15 }, { freq: 740, at: 0.5, length: 0.15 }],
  };
  for (const note of notes[sound.id] ?? []) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = note.freq;
    oscillator.connect(gain);
    gain.connect(context.destination);
    const start = context.currentTime + note.at;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.3, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + note.length);
    oscillator.start(start);
    oscillator.stop(start + note.length);
  }
  window.setTimeout(() => void context.close(), 2500);
}

const STORAGE_KEY = "agork-editor.reminder-prefs";

// Lê as preferências salvas; se não houver ou estiverem corrompidas, usa o padrão.
export function loadReminderPrefs(): ReminderPrefs {
  try {
    return sanitizeReminderPrefs(JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"));
  } catch {
    return DEFAULT_REMINDER_PREFS;
  }
}

export function saveReminderPrefs(prefs: ReminderPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Espaço cheio ou bloqueado: as preferências valem só nesta sessão.
  }
}
