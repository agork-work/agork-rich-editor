// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderDoc } from "../src/dom";
import { parseDocument, serializeDocument } from "../src/document";
import { detectEmbed } from "../src/embed";
import { createState } from "../src/model";
import { insertAtomAfterCaret, setSelection } from "../src/operations";

describe("rich-editor: links incorporados", () => {
  it("detecta YouTube e Vimeo como vídeo com iframe", () => {
    expect(detectEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toMatchObject({ mode: "iframe", src: "https://www.youtube.com/embed/dQw4w9WgXcQ", kind: "video" });
    expect(detectEmbed("https://youtu.be/dQw4w9WgXcQ")).toMatchObject({ mode: "iframe", kind: "video" });
    expect(detectEmbed("https://vimeo.com/123456")).toMatchObject({ mode: "iframe", src: "https://player.vimeo.com/video/123456", kind: "video" });
  });

  it("YouTube Music usa o player do YouTube", () => {
    expect(detectEmbed("https://music.youtube.com/watch?v=dQw4w9WgXcQ")).toMatchObject({ mode: "iframe", src: "https://www.youtube.com/embed/dQw4w9WgXcQ", kind: "video" });
    expect(detectEmbed("https://www.youtube.com/playlist?list=PLabc123")).toMatchObject({ mode: "iframe", src: "https://www.youtube.com/embed/videoseries?list=PLabc123" });
  });

  it("outros apps de música e vídeo têm player de incorporação", () => {
    expect(detectEmbed("https://music.apple.com/br/album/nome/123?i=456")).toMatchObject({ mode: "iframe", src: "https://embed.music.apple.com/br/album/nome/123?i=456", kind: "audio" });
    expect(detectEmbed("https://www.deezer.com/br/track/789")).toMatchObject({ mode: "iframe", src: "https://widget.deezer.com/widget/dark/track/789", kind: "audio" });
    expect(detectEmbed("https://tidal.com/browse/track/321")).toMatchObject({ mode: "iframe", src: "https://embed.tidal.com/tracks/321", kind: "audio" });
    expect(detectEmbed("https://dai.ly/x8abc")).toMatchObject({ mode: "iframe", src: "https://www.dailymotion.com/embed/video/x8abc", kind: "video" });
  });

  it("detecta Spotify e SoundCloud como áudio com iframe", () => {
    expect(detectEmbed("https://open.spotify.com/track/abc123")).toMatchObject({ mode: "iframe", src: "https://open.spotify.com/embed/track/abc123", kind: "audio" });
    expect(detectEmbed("https://soundcloud.com/artist/track")).toMatchObject({ mode: "iframe", kind: "audio" });
  });

  it("arquivo de mídia direto vira vídeo ou áudio nativo", () => {
    expect(detectEmbed("https://exemplo.com/clip.mp4")).toMatchObject({ mode: "video" });
    expect(detectEmbed("https://exemplo.com/som.mp3?x=1")).toMatchObject({ mode: "audio" });
  });

  it("endereço comum vira cartão de site", () => {
    expect(detectEmbed("https://exemplo.com/artigo")).toMatchObject({ mode: "link", host: "exemplo.com" });
  });

  it("o tipo escolhido pelo usuário vence a detecção", () => {
    expect(detectEmbed("https://exemplo.com/artigo", "video")).toMatchObject({ mode: "video" });
    expect(detectEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "site")).toMatchObject({ mode: "link" });
  });

  it("endereço inválido não é detectado", () => {
    expect(detectEmbed("não é link")).toBeNull();
    expect(detectEmbed("javascript:alert(1)")).toBeNull();
  });

  it("o bloco vai e volta em Markdown", () => {
    const state = insertAtomAfterCaret(
      setSelection(createState(parseDocument("Texto")), { anchor: { block: 0, offset: 0 }, focus: { block: 0, offset: 0 } }),
      { type: "embed", attrs: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", kind: "auto" } },
    );
    const md = serializeDocument(state.doc);
    expect(md).toContain('<div class="markdown-embed" data-kind="auto" data-url="https://www.youtube.com/watch?v=dQw4w9WgXcQ">');
    expect(serializeDocument(parseDocument(md))).toBe(md);
  });

  it("o DOM mostra iframe para YouTube", () => {
    const state = insertAtomAfterCaret(
      setSelection(createState(parseDocument("Texto")), { anchor: { block: 0, offset: 0 }, focus: { block: 0, offset: 0 } }),
      { type: "embed", attrs: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", kind: "auto" } },
    );
    const root = document.createElement("div");
    renderDoc(root, state.doc);
    expect(root.querySelector('[data-atom="embed"] iframe')?.getAttribute("src")).toBe("https://www.youtube.com/embed/dQw4w9WgXcQ");
  });
});
