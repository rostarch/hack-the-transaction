import { performance } from 'node:perf_hooks';

export class GameClock {
  #elapsed = 0;
  #anchor = performance.now();
  #waiting = new Set();

  constructor(speed) {
    this.speed = speed;
    this.closed = false;
  }

  now() {
    return this.#elapsed + (performance.now() - this.#anchor) * this.speed;
  }

  setSpeed(speed) {
    this.#elapsed = this.now();
    this.#anchor = performance.now();
    this.speed = speed;
    for (const waiter of this.#waiting) this.#schedule(waiter);
  }

  #schedule(waiter) {
    clearTimeout(waiter.timer);
    waiter.timer = setTimeout(() => {
      if (waiter.deadline > this.now()) this.#schedule(waiter);
      else waiter.finish(true);
    }, Math.max(0, (waiter.deadline - this.now()) / this.speed));
    waiter.timer.unref();
  }

  sleep(gameMs, signal) {
    if (this.closed || signal?.aborted) return Promise.resolve(false);
    return new Promise((resolve) => {
      const cancel = () => waiter.finish(false);
      const waiter = {
        deadline: this.now() + Math.max(0, gameMs),
        finish: (elapsed) => {
          clearTimeout(waiter.timer);
          this.#waiting.delete(waiter);
          signal?.removeEventListener('abort', cancel);
          resolve(elapsed);
        },
      };
      this.#waiting.add(waiter);
      signal?.addEventListener('abort', cancel, { once: true });
      this.#schedule(waiter);
    });
  }

  close() {
    this.closed = true;
    for (const waiter of this.#waiting) waiter.finish(false);
  }
}
