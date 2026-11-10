// Conversão entre a tela e um referencial girado em torno de (cx, cy).
// `toScreen` leva um ponto do referencial da imagem (sem girar) para a tela; `toLocal` faz o inverso.
export function rotationFrame(cx: number, cy: number, rotation: number) {
  const rad = (rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    toScreen: (x: number, y: number) => ({ x: cx + x * cos - y * sin, y: cy + x * sin + y * cos }),
    toLocal: (px: number, py: number) => {
      const dx = px - cx;
      const dy = py - cy;
      return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
    },
  };
}
