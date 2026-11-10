import { describe, expect, it } from "vitest";
import { rotationFrame } from "../src/geometry";

const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe("rich-editor: referencial da imagem girada", () => {
  it("girar 90° leva a borda direita para baixo (sentido horário na tela)", () => {
    const frame = rotationFrame(100, 100, 90);
    close(frame.toScreen(50, 0), { x: 100, y: 150 });
  });

  it("sem rotação, o ponto fica onde está", () => {
    const frame = rotationFrame(100, 100, 0);
    close(frame.toScreen(10, -5), { x: 110, y: 95 });
  });

  it("ida e volta devolve o mesmo ponto para qualquer ângulo", () => {
    for (const angle of [0, 33, 90, 180, 270]) {
      const frame = rotationFrame(40, 60, angle);
      const screen = frame.toScreen(12, -7);
      close(frame.toLocal(screen.x, screen.y), { x: 12, y: -7 });
    }
  });
});
