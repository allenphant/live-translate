import { describe, it, expect } from 'vitest';
import { float32ToPcm16, pcm16ToFloat32, resample, AudioChunker } from './processor.js';

describe('float32ToPcm16', () => {
  it('converts silence (zeros) correctly', () => {
    const input = new Float32Array([0, 0, 0, 0]);
    const pcm = float32ToPcm16(input);
    const view = new Int16Array(pcm);
    expect(view.every((v) => v === 0)).toBe(true);
  });

  it('converts max positive value', () => {
    const input = new Float32Array([1.0]);
    const pcm = float32ToPcm16(input);
    const view = new Int16Array(pcm);
    expect(view[0]).toBe(32767);
  });

  it('converts max negative value', () => {
    const input = new Float32Array([-1.0]);
    const pcm = float32ToPcm16(input);
    const view = new Int16Array(pcm);
    expect(view[0]).toBe(-32768);
  });

  it('round-trips with pcm16ToFloat32 within tolerance', () => {
    const original = new Float32Array([0.0, 0.5, -0.5, 0.25, -0.75]);
    const pcm = float32ToPcm16(original);
    const restored = pcm16ToFloat32(pcm);
    for (let i = 0; i < original.length; i++) {
      expect(Math.abs(original[i] - restored[i])).toBeLessThan(0.001);
    }
  });
});

describe('resample', () => {
  it('downsamples 48kHz to 16kHz (ratio 3:1)', () => {
    // 480 samples at 48kHz = 10ms → should produce 160 samples at 16kHz
    const input = new Float32Array(480);
    for (let i = 0; i < 480; i++) {
      input[i] = Math.sin((2 * Math.PI * 440 * i) / 48000);
    }
    const output = resample(input, 48000, 16000);
    expect(output.length).toBe(160);
  });

  it('returns same length when rates are equal', () => {
    const input = new Float32Array(100);
    const output = resample(input, 16000, 16000);
    expect(output.length).toBe(100);
  });
});

describe('AudioChunker', () => {
  it('produces chunks of correct size for 100ms at 16kHz', () => {
    const chunker = new AudioChunker({ sampleRate: 16000, chunkMs: 100 });
    // Feed 200ms of audio at 48kHz
    const samples = new Float32Array(9600); // 200ms at 48kHz
    const chunks = chunker.process(samples, 48000);
    // 200ms at 16kHz = 3200 samples
    // 100ms at 16kHz = 1600 samples = 3200 bytes
    // So we should get exactly 2 chunks
    expect(chunks.length).toBe(2);
    expect(chunks[0].byteLength).toBe(3200);
  });

  it('preserves data integrity when passing through', () => {
    const chunker = new AudioChunker({ sampleRate: 16000, chunkMs: 10 });
    // Feed 10ms of audio at 16kHz -> 160 samples
    const samples = new Float32Array(160);
    for (let i = 0; i < 160; i++) {
      samples[i] = (i % 2 === 0) ? 0.5 : -0.5;
    }
    
    const chunks = chunker.process(samples, 16000);
    expect(chunks.length).toBe(1);
    
    const output = pcm16ToFloat32(chunks[0]);
    expect(output.length).toBe(160);
    for (let i = 0; i < 160; i++) {
      expect(Math.abs(output[i] - samples[i])).toBeLessThan(0.001);
    }
  });

  it('buffers partial chunks and emits on flush', () => {
    const chunker = new AudioChunker({ sampleRate: 16000, chunkMs: 100 });
    // Feed 50ms of audio at 16kHz = 800 samples
    const samples = new Float32Array(800);
    const chunks = chunker.process(samples, 16000);
    expect(chunks.length).toBe(0); // not enough for a full chunk

    const flushed = chunker.flush();
    expect(flushed).not.toBeNull();
    expect(flushed!.byteLength).toBe(1600); // 800 samples × 2 bytes (partial)
  });
});
