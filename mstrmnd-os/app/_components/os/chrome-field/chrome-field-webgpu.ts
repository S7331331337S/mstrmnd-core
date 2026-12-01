import { clock, effect, frameLoop, init, surface } from "vgpu";
import type { ChromeFieldHandle, ChromeFieldPointer } from "./types";
import fragment from "./chrome-field.wgsl";

const FRAME_MS = 1000 / 24;

export async function createWebGpuChromeField(
  canvas: HTMLCanvasElement,
  getPointer: () => ChromeFieldPointer,
): Promise<ChromeFieldHandle> {
  const gpu = await init({ label: "mstrmnd-chrome-field" });
  try {
    const output = surface(gpu, canvas, { dpr: [1, 1.5], alphaMode: "opaque" });
    const shader = effect(gpu, fragment, { label: "mstrmnd-chrome-field" });
    const tick = clock(gpu);
    let paused = false;
    let last = 0;
    const loop = frameLoop(gpu, (currentFrame) => {
      if (paused) return;
      const now = performance.now();
      if (now - last < FRAME_MS) return;
      last = now;
      const rect = canvas.getBoundingClientRect();
      const pointer = getPointer();
      shader.set({
        time: tick.time,
        pointer: [pointer.x, pointer.y],
        resolution: [Math.max(1, rect.width), Math.max(1, rect.height)],
      });
      currentFrame.pass(output, shader);
    });
    return {
      backend: "webgpu" as const,
      pause() {
        paused = true;
      },
      resume() {
        paused = false;
        last = 0;
      },
      dispose() {
        loop.stop();
        gpu.dispose();
      },
    };
  } catch (error) {
    gpu.dispose();
    throw error;
  }
}
