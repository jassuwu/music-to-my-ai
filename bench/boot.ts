/** Runs before our own scripts in every frame: hands them a chrome, and lets the bench listen in. */
const up = parent as any;
(window as any).chrome = up.chromeFor(window);

/** Every AudioContext and every message the audio thread sends, for measuring with. */
const Real = window.AudioContext;
window.AudioContext = class extends Real {
  constructor(o?: AudioContextOptions) {
    super(o);
    up.heard.ctx = this;
    up.heard.clock = performance;
  }
};
const Worklet = window.AudioWorkletNode;
window.AudioWorkletNode = class extends Worklet {
  constructor(ctx: BaseAudioContext, name: string, o?: AudioWorkletNodeOptions) {
    super(ctx, name, o);
    this.port.addEventListener("message", (e) => up.heard.tell(e.data));
  }
};
export {};
