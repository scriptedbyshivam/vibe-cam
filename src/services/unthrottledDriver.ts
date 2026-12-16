/**
 * Unthrottled 60 FPS Background Clock Driver
 * 
 * Browsers (especially Chromium / Edge) suspend requestAnimationFrame and clamp
 * setTimeout/setInterval to 1000ms when a tab is minimized or switched to the background.
 * 
 * Web Workers run on an independent OS thread and are NOT throttled by the browser.
 * This driver creates an inline Web Worker ticker that continuously fires at 60 FPS,
 * ensuring that AI face tracking, camera buffering, audio synchronization, and video
 * rendering continue completely uninterrupted when you switch tabs to Google Meet, OmeTV, or Teams.
 */

type TickCallback = (now: number) => void;

export class UnthrottledDriver {
  private worker: Worker | null = null;
  private listeners = new Set<TickCallback>();
  private isRunning = false;
  private lastRafTime = performance.now();

  constructor() {
    this.initWorker();
  }

  private initWorker() {
    try {
      const code = `
        let timer = null;
        self.onmessage = function(e) {
          if (e.data === 'start') {
            if (!timer) {
              timer = setInterval(function() {
                self.postMessage(performance.now());
              }, 1000 / 60); // 60 FPS continuous background clock (~16.66ms)
            }
          } else if (e.data === 'stop') {
            if (timer) {
              clearInterval(timer);
              timer = null;
            }
          }
        };
      `;
      const blob = new Blob([code], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      this.worker = new Worker(url);

      this.worker.onmessage = (e: MessageEvent<number>) => {
        const now = e.data || performance.now();
        // If native requestAnimationFrame has stalled for >= 18ms (e.g. background tab, unfocused, or minimized),
        // drive frames via the unthrottled Web Worker thread at locked 60 FPS!
        if (now - this.lastRafTime >= 18) {
          this.dispatchTick(now);
        }
      };
    } catch (err) {
      console.warn('[UnthrottledDriver] Web Worker not available, using fallback timer:', err);
    }
  }


