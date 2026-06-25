/**
 * Convert Float32 samples [-1, 1] to 16-bit signed PCM.
 */
export function float32ToPcm16(samples: Float32Array): ArrayBuffer {
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new Int16Array(buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view[i] = clamped < 0 ? clamped * 32768 : clamped * 32767;
  }
  return buffer;
}

/**
 * Convert 16-bit signed PCM to Float32 samples [-1, 1].
 */
export function pcm16ToFloat32(pcm: ArrayBuffer): Float32Array {
  const view = new Int16Array(pcm);
  const output = new Float32Array(view.length);
  for (let i = 0; i < view.length; i++) {
    output[i] = view[i] / (view[i] < 0 ? 32768 : 32767);
  }
  return output;
}

/**
 * Simple linear interpolation resampler.
 */
export function resample(
  samples: Float32Array,
  fromRate: number,
  toRate: number,
): Float32Array {
  if (fromRate === toRate) {
    return new Float32Array(samples);
  }

  const ratio = fromRate / toRate;
  const outputLength = Math.round(samples.length / ratio);
  const output = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i++) {
    const srcIndex = i * ratio;
    const srcFloor = Math.floor(srcIndex);
    const srcCeil = Math.min(srcFloor + 1, samples.length - 1);
    const frac = srcIndex - srcFloor;
    output[i] = samples[srcFloor] * (1 - frac) + samples[srcCeil] * frac;
  }

  return output;
}

/**
 * Buffers incoming audio and emits fixed-size PCM chunks suitable
 * for streaming to Gemini Live API.
 */
export class AudioChunker {
  private readonly targetSampleRate: number;
  private readonly chunkSamples: number;
  private buffer: Float32Array;
  private writePos = 0;

  constructor(options: { sampleRate: number; chunkMs: number }) {
    this.targetSampleRate = options.sampleRate;
    this.chunkSamples = (options.sampleRate * options.chunkMs) / 1000;
    this.buffer = new Float32Array(this.targetSampleRate); // 1 sec buffer
  }

  /**
   * Process incoming audio samples, resample to target rate,
   * and return zero or more complete PCM chunks.
   */
  process(samples: Float32Array, inputSampleRate: number): ArrayBuffer[] {
    const resampled = resample(samples, inputSampleRate, this.targetSampleRate);
    this.appendToBuffer(resampled);
    return this.drainChunks();
  }

  /**
   * Flush any remaining buffered audio as a (possibly short) PCM chunk.
   */
  flush(): ArrayBuffer | null {
    if (this.writePos === 0) return null;
    const remaining = this.buffer.slice(0, this.writePos);
    this.writePos = 0;
    return float32ToPcm16(remaining);
  }

  private appendToBuffer(samples: Float32Array): void {
    while (this.writePos + samples.length > this.buffer.length) {
      const newBuffer = new Float32Array(this.buffer.length * 2);
      newBuffer.set(this.buffer);
      this.buffer = newBuffer;
    }
    this.buffer.set(samples, this.writePos);
    this.writePos += samples.length;
  }

  private drainChunks(): ArrayBuffer[] {
    const chunks: ArrayBuffer[] = [];
    while (this.writePos >= this.chunkSamples) {
      const chunk = this.buffer.slice(0, this.chunkSamples);
      chunks.push(float32ToPcm16(chunk));

      const remaining = this.buffer.slice(this.chunkSamples, this.writePos);
      this.buffer.set(remaining, 0);
      this.writePos -= this.chunkSamples;
    }
    return chunks;
  }
}
