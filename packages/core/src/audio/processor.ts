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
 * Stateful linear interpolation resampler with optional low-pass filter.
 */
class Resampler {
  private readonly ratio: number;
  private fractionalOffset = 0;
  private lastValue = 0;
  private readonly alpha: number;
  private readonly isDownsampling: boolean;
  private lastSampleOfPrevChunk: number | null = null;

  constructor(public readonly fromRate: number, public readonly toRate: number) {
    this.ratio = fromRate / toRate;
    this.isDownsampling = fromRate > toRate;

    if (this.isDownsampling) {
      // Basic one-pole low-pass filter (approx cutoff at target Nyquist)
      this.alpha = 1 / ((fromRate / (Math.PI * toRate)) + 1);
    } else {
      this.alpha = 1.0;
    }
  }

  reset(): void {
    this.fractionalOffset = 0;
    this.lastValue = 0;
    this.lastSampleOfPrevChunk = null;
  }

  process(samples: Float32Array, isLastChunk = false): Float32Array {
    if (this.fromRate === this.toRate) {
      return new Float32Array(samples);
    }
    if (samples.length === 0) {
      return new Float32Array(0);
    }

    let filtered = samples;
    if (this.isDownsampling) {
      filtered = new Float32Array(samples.length);
      for (let i = 0; i < samples.length; i++) {
        this.lastValue = this.alpha * samples[i] + (1 - this.alpha) * this.lastValue;
        filtered[i] = this.lastValue;
      }
    }

    // Estimate output length safely
    const estimatedLength = Math.ceil((samples.length - this.fractionalOffset) / this.ratio) + 2;
    const output = new Float32Array(estimatedLength);
    let outIdx = 0;

    let srcIndex = this.fractionalOffset;
    const limit = isLastChunk ? samples.length : samples.length - 1;
    
    while (Math.floor(srcIndex) < limit) {
      const srcFloor = Math.floor(srcIndex);
      const frac = srcIndex - srcFloor;
      
      let valFloor = 0;
      if (srcFloor < 0) {
        valFloor = this.lastSampleOfPrevChunk !== null ? this.lastSampleOfPrevChunk : filtered[0];
      } else {
        valFloor = filtered[srcFloor];
      }

      const srcCeil = srcFloor + 1;
      let valCeil = 0;
      if (srcCeil < 0) {
        valCeil = this.lastSampleOfPrevChunk !== null ? this.lastSampleOfPrevChunk : filtered[0];
      } else if (srcCeil >= samples.length) {
        valCeil = filtered[samples.length - 1]; // Clamp for the very last sample of the last chunk
      } else {
        valCeil = filtered[srcCeil];
      }

      output[outIdx++] = valFloor * (1 - frac) + valCeil * frac;
      
      srcIndex += this.ratio;
    }
    
    this.lastSampleOfPrevChunk = filtered[samples.length - 1];
    this.fractionalOffset = srcIndex - samples.length;
    
    return output.slice(0, outIdx);
  }
}

/**
 * Simple linear interpolation resampler (stateless).
 * Provided exactly as specified in the brief for one-off usage.
 */
export function resample(
  samples: Float32Array,
  fromRate: number,
  toRate: number,
): Float32Array {
  const ratio = fromRate / toRate;
  const newLength = Math.round(samples.length / ratio);
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const srcIndex = i * ratio;
    const srcFloor = Math.floor(srcIndex);
    const srcCeil = Math.min(srcFloor + 1, samples.length - 1);
    const frac = srcIndex - srcFloor;
    result[i] = samples[srcFloor] * (1 - frac) + samples[srcCeil] * frac;
  }
  return result;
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
  private resampler: Resampler | null = null;
  private inputSampleRate: number | null = null;

  constructor(options: { sampleRate: number; chunkMs: number }) {
    this.targetSampleRate = options.sampleRate;
    this.chunkSamples = Math.floor((options.sampleRate * options.chunkMs) / 1000);
    if (this.chunkSamples <= 0) {
      throw new Error(`chunkMs must be large enough to produce at least 1 sample (got ${options.chunkMs}ms, resulting in ${this.chunkSamples} samples)`);
    }
    this.buffer = new Float32Array(this.targetSampleRate); // 1 sec buffer
  }

  /**
   * Process incoming audio samples, resample to target rate,
   * and return zero or more complete PCM chunks.
   */
  process(samples: Float32Array, inputSampleRate: number): ArrayBuffer[] {
    if (!this.resampler || this.inputSampleRate !== inputSampleRate) {
      this.resampler = new Resampler(inputSampleRate, this.targetSampleRate);
      this.inputSampleRate = inputSampleRate;
    }
    const resampled = this.resampler.process(samples);
    this.appendToBuffer(resampled);
    return this.drainChunks();
  }

  /**
   * Flush any remaining buffered audio as a (possibly short) PCM chunk.
   */
  flush(): ArrayBuffer | null {
    if (this.resampler) {
      this.resampler.reset();
    }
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
    let readPos = 0;
    
    while (this.writePos - readPos >= this.chunkSamples) {
      const chunk = this.buffer.subarray(readPos, readPos + this.chunkSamples);
      chunks.push(float32ToPcm16(chunk));
      readPos += this.chunkSamples;
    }

    if (readPos > 0) {
      const remaining = this.buffer.subarray(readPos, this.writePos);
      this.buffer.set(remaining, 0);
      this.writePos -= readPos;
    }
    
    return chunks;
  }
}
