// Links incorporados: vídeo, áudio ou site. A detecção é pelo endereço (YouTube, Vimeo, Spotify,
// SoundCloud, arquivos de mídia direto); o usuário pode forçar o tipo quando a detecção não basta.

export type EmbedChoice = "auto" | "video" | "audio" | "site";

export type EmbedView =
  | { mode: "iframe"; src: string; kind: "video" | "audio"; host: string }
  | { mode: "video"; src: string; host: string }
  | { mode: "audio"; src: string; host: string }
  | { mode: "link"; href: string; host: string };

const VIDEO_FILE = /\.(mp4|webm|mov|m4v|ogv)(\?|#|$)/i;
const AUDIO_FILE = /\.(mp3|wav|ogg|oga|m4a|flac|aac)(\?|#|$)/i;

function parse(url: string): URL | null {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed : null;
  } catch {
    return null;
  }
}

// Endereço de incorporação de um provedor conhecido, ou null.
function providerEmbed(url: URL): { src: string; kind: "video" | "audio" } | null {
  const host = url.hostname.replace(/^www\./, "");
  // YouTube e YouTube Music: o mesmo player de vídeo (música do YouTube Music toca nele).
  if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com" || host === "youtu.be") {
    const id = host === "youtu.be" ? url.pathname.slice(1) : url.searchParams.get("v") ?? "";
    if (/^[\w-]{6,}$/.test(id)) return { src: `https://www.youtube.com/embed/${id}`, kind: "video" };
    const list = url.searchParams.get("list");
    if (list && /^[\w-]+$/.test(list)) return { src: `https://www.youtube.com/embed/videoseries?list=${list}`, kind: "video" };
  }
  if (host === "vimeo.com") {
    const id = url.pathname.match(/\/(\d+)/)?.[1];
    if (id) return { src: `https://player.vimeo.com/video/${id}`, kind: "video" };
  }
  if (host === "dailymotion.com" || host === "dai.ly") {
    const id = host === "dai.ly" ? url.pathname.slice(1).split("/")[0] : url.pathname.match(/\/video\/([a-z0-9]+)/i)?.[1];
    if (id && /^[a-z0-9]+$/i.test(id)) return { src: `https://www.dailymotion.com/embed/video/${id}`, kind: "video" };
  }
  if (host === "open.spotify.com") {
    const match = url.pathname.match(/^\/(track|album|playlist|episode|show)\/([\w]+)/);
    if (match) return { src: `https://open.spotify.com/embed/${match[1]}/${match[2]}`, kind: "audio" };
  }
  if (host === "music.apple.com") {
    // Mesmo caminho, no domínio de incorporação da Apple.
    return { src: `https://embed.music.apple.com${url.pathname}${url.search}`, kind: "audio" };
  }
  if (host === "deezer.com") {
    const match = url.pathname.match(/\/(?:[a-z]{2}\/)?(track|album|playlist)\/(\d+)/);
    if (match) return { src: `https://widget.deezer.com/widget/dark/${match[1]}/${match[2]}`, kind: "audio" };
  }
  if (host === "tidal.com") {
    const match = url.pathname.match(/\/(?:browse\/)?track\/(\d+)/);
    if (match) return { src: `https://embed.tidal.com/tracks/${match[1]}`, kind: "audio" };
  }
  if (host === "soundcloud.com") {
    return { src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(url.toString())}`, kind: "audio" };
  }
  return null;
}

// Como exibir o endereço. `choice` "auto" detecta; outro valor força o tipo.
export function detectEmbed(address: string, choice: EmbedChoice = "auto"): EmbedView | null {
  const url = parse(address);
  if (!url) return null;
  const host = url.hostname.replace(/^www\./, "");
  const provider = providerEmbed(url);
  if (choice === "site") return { mode: "link", href: url.toString(), host };
  if (provider && (choice === "auto" || choice === provider.kind)) return { mode: "iframe", src: provider.src, kind: provider.kind, host };
  const path = url.pathname;
  const isVideo = VIDEO_FILE.test(path);
  const isAudio = AUDIO_FILE.test(path);
  if (choice === "video") return { mode: "video", src: url.toString(), host };
  if (choice === "audio") return { mode: "audio", src: url.toString(), host };
  if (isVideo) return { mode: "video", src: url.toString(), host };
  if (isAudio) return { mode: "audio", src: url.toString(), host };
  if (provider) return { mode: "iframe", src: provider.src, kind: provider.kind, host };
  return { mode: "link", href: url.toString(), host };
}

// Nome curto do tipo, para a legenda do bloco.
export function embedKindLabel(view: EmbedView, pt: boolean): string {
  if (view.mode === "link") return pt ? "Site" : "Site";
  if (view.mode === "video" || (view.mode === "iframe" && view.kind === "video")) return pt ? "Vídeo" : "Video";
  return pt ? "Áudio" : "Audio";
}
