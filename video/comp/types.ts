// Shapes shared by the Node scripts and the composition that runs in the browser.

/** A rectangle in a screenshot's CSS pixels, relative to the browser's viewport. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One screenshot of the published playground, with the boxes of the parts the video points at. */
export interface Shot {
  file: string;
  /** The viewport, in CSS pixels. */
  width: number;
  height: number;
  /** Device pixels per CSS pixel. */
  dpr: number;
  boxes: Record<string, Box>;
}

/** The typing sequence: one crop of the edited line per typed character, laid over `shot` at `clip`. */
export interface Typing {
  shot: string;
  clip: Box;
  files: string[];
  /** The caret after each crop's characters, in the shot's CSS pixels. Screenshots hide the real one. */
  carets: Array<{ x: number; y: number; height: number } | null>;
}

export interface Manifest {
  url: string;
  capturedAt: string;
  shots: Record<string, Shot>;
  typing: Typing;
  /** An SVG QR code for the playground's address. */
  qrSvg: string;
}

export interface SceneTiming {
  id: string;
  start: number;
  end: number;
  voiceStart: number;
  voiceDuration: number;
  text: string;
  /** The start time of each character of `text`, in seconds from `voiceStart`, if the voice gave them. */
  charStarts: number[] | null;
}

export interface Timeline {
  fps: number;
  width: number;
  height: number;
  duration: number;
  scenes: SceneTiming[];
  /** For the end card's credit line. */
  voiceCredit: string;
}

/** What the composition's page offers the renderer. */
export interface CompWindow {
  /** Builds every element and waits for the fonts and images. Returns how many images there are. */
  __setup(timeline: Timeline, manifest: Manifest): Promise<number>;
  /** Sets every element for the time t, in seconds. */
  __frame(t: number): void;
  /** The interface sounds the composition asked for, in time order. */
  __sounds(): SoundEvent[];
}

export type SoundKind = 'whoosh' | 'click' | 'pop' | 'tick' | 'success' | 'error' | 'rise';

export interface SoundEvent {
  t: number;
  kind: SoundKind;
  gain?: number;
}
