import { grid, loopStart, type Score } from './music-score';

const url = (file: string) => '/audio/music/' + file + '.mp3';

/** One decode at a time. Nothing connects this one-frame decoder to the speakers.
 * Decoding on the live context would expand every part to the device's sample rate. */
export class Library {
  readonly buffers = new Map<string, AudioBuffer>();
  private decoders = new Map<number, OfflineAudioContext>();
  private requested = new Set<string>();
  private bytes = 0;
  private decoding = Promise.resolve();
  private request?: AbortController;
  private batch = 0;
  private keeping?: AbortController;

  cancel(stop = true) {
    if (stop) this.keeping?.abort();
    this.batch++;
    this.request?.abort();
  }

  /** Keep at most the two sets of four parts during a change of music. */
  retain(score: Score, loopsOnly = false) {
    const names = new Set(score.parts.map(p => p.file));
    if (!loopsOnly && score.answers) names.add(score.answers.file);
    for (const file of this.requested) if (!names.has(file)) this.requested.delete(file);
    for (const [file, buffer] of this.buffers) if (!names.has(file)) {
      this.buffers.delete(file);
      this.bytes -= 4 * buffer.length * buffer.numberOfChannels;
    }
  }

  private async load(file: string, score: Score, batch: number, loop: boolean) {
    if (batch !== this.batch || this.buffers.has(file)) return;
    this.requested.add(file);
    const request = this.request = new AbortController();
    const timer = setTimeout(() => request.abort(), 25000);
    try {
      const response = await fetch(url(file), { signal: request.signal });
      if (!response.ok) throw new Error('Missing music');
      const data = await response.arrayBuffer();
      if (request.signal.aborted) throw new Error('Music request cancelled');
      // A navigation can abort a request, but it cannot cancel a native decode in progress.
      const next = this.decoding.then(async () => {
        if (batch !== this.batch) return;
        let decoder = this.decoders.get(score.rate);
        if (!decoder) {
          decoder = new OfflineAudioContext(2, 1, score.rate);
          this.decoders.set(score.rate, decoder);
        }
        const buffer = await decoder.decodeAudioData(data);
        if (batch !== this.batch) return;
        const bytes = 4 * buffer.length * buffer.numberOfChannels;
        if (this.bytes + bytes >= 60_000_000 || buffer.sampleRate !== score.rate
          || loop && buffer.duration < loopStart(score, buffer.length) + grid(score).loop - 1 / score.rate) {
          throw new Error('Invalid music buffer');
        }
        this.buffers.set(file, buffer);
        this.bytes += bytes;
      });
      this.decoding = next.catch(() => {});
      await next;
    } catch (error) {
      if (batch === this.batch) throw error;
    } finally { clearTimeout(timer); }
  }

  async prepare(score: Score) {
    this.cancel(false);
    const batch = this.batch;
    for (const part of score.parts) await this.load(part.file, score, batch, true);
    if (batch !== this.batch) return false;
    // Optional answers never postpone the main score.
    void (async () => {
      const { answers } = score;
      for (let i = 0; answers && i < 3 && batch === this.batch && !this.buffers.has(answers.file); i++) {
        if (i) await new Promise(next => setTimeout(next, 8000 * i));
        await this.load(answers.file, score, batch, false).catch(() => {});
      }
    })();
    return true;
  }

  /** On first install some files finish before the service worker owns this page. */
  async keep() {
    this.keeping?.abort();
    const request = this.keeping = new AbortController();
    for (const path of [import.meta.url, ...Array.from(this.requested, url)]) {
      if (request.signal.aborted) return;
      await fetch(path, { signal: request.signal }).then(r => r.body?.cancel()).catch(() => {});
    }
  }
}
