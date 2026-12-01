export type ChromeFieldPointer = {
  x: number;
  y: number;
};

export type ChromeFieldBackend = "webgpu" | "webgl2";

export type ChromeFieldHandle = {
  backend: ChromeFieldBackend;
  pause(): void;
  resume(): void;
  dispose(): void;
};
