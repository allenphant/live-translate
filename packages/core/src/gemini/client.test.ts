// packages/core/src/gemini/client.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GeminiLiveClient } from './client.js';
import type { GeminiSessionConfig } from './types.js';

const TEST_CONFIG: GeminiSessionConfig = {
  apiKey: 'test-api-key',
  model: 'gemini-2.0-flash-live-001',
  sourceLanguage: 'zh-TW',
  targetLanguage: 'en-US',
  responseModalities: ['AUDIO', 'TEXT'],
};

// Mock WebSocket
class MockWebSocket {
  static instances: MockWebSocket[] = [];
  url: string;
  readyState = 0; // CONNECTING
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onerror: ((e: Error) => void) | null = null;
  sent: string[] = [];

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = 3; // CLOSED
    this.onclose?.({ code: 1000, reason: 'normal' });
  }

  // Test helpers
  simulateOpen() {
    this.readyState = 1; // OPEN
    this.onopen?.();
  }

  simulateMessage(data: object) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }

  simulateClose(code = 1000, reason = 'normal') {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

describe('GeminiLiveClient', () => {
  let client: GeminiLiveClient;

  beforeEach(() => {
    MockWebSocket.instances = [];
    // @ts-expect-error -- replacing global WebSocket for test
    globalThis.WebSocket = MockWebSocket;
    client = new GeminiLiveClient();
  });

  afterEach(() => {
    client.disconnect();
  });

  it('starts in idle state', () => {
    expect(client.state).toBe('idle');
  });

  it('connects to Gemini WebSocket endpoint with API key', async () => {
    const connectPromise = client.connect(TEST_CONFIG);
    const ws = MockWebSocket.instances[0];
    expect(ws).toBeDefined();
    expect(ws.url).toContain('generativelanguage.googleapis.com');
    expect(ws.url).toContain('key=test-api-key');

    ws.simulateOpen();
    // After open, client should send setup message
    ws.simulateMessage({ setupComplete: {} });
    await connectPromise;

    expect(client.state).toBe('connected');
  });

  it('sends setup message on WebSocket open', async () => {
    const connectPromise = client.connect(TEST_CONFIG);
    const ws = MockWebSocket.instances[0];

    ws.simulateOpen();
    ws.simulateMessage({ setupComplete: {} });
    await connectPromise;

    expect(ws.sent.length).toBeGreaterThanOrEqual(1);
    const setupMsg = JSON.parse(ws.sent[0]);
    expect(setupMsg.setup).toBeDefined();
    expect(setupMsg.setup.model).toContain('gemini-2.0-flash-live-001');
    expect(setupMsg.setup.generationConfig.responseModalities).toEqual(['AUDIO', 'TEXT']);
  });

  it('sends audio chunks as base64-encoded realtimeInput', async () => {
    const connectPromise = client.connect(TEST_CONFIG);
    const ws = MockWebSocket.instances[0];
    ws.simulateOpen();
    ws.simulateMessage({ setupComplete: {} });
    await connectPromise;

    const pcmData = new ArrayBuffer(3200); // 100ms of 16kHz 16-bit mono
    client.sendAudio(pcmData);

    const lastMsg = JSON.parse(ws.sent[ws.sent.length - 1]);
    expect(lastMsg.realtimeInput).toBeDefined();
    expect(lastMsg.realtimeInput.mediaChunks[0].mimeType).toBe('audio/pcm;rate=16000');
    expect(typeof lastMsg.realtimeInput.mediaChunks[0].data).toBe('string'); // base64
  });

  it('emits text events on serverContent with text parts', async () => {
    const connectPromise = client.connect(TEST_CONFIG);
    const ws = MockWebSocket.instances[0];
    ws.simulateOpen();
    ws.simulateMessage({ setupComplete: {} });
    await connectPromise;

    const textHandler = vi.fn();
    client.on('text', textHandler);

    ws.simulateMessage({
      serverContent: {
        modelTurn: {
          parts: [{ text: 'Hello world' }],
        },
      },
    });

    expect(textHandler).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Hello world' })
    );
  });

  it('emits audio events on serverContent with inlineData parts', async () => {
    const connectPromise = client.connect(TEST_CONFIG);
    const ws = MockWebSocket.instances[0];
    ws.simulateOpen();
    ws.simulateMessage({ setupComplete: {} });
    await connectPromise;

    const audioHandler = vi.fn();
    client.on('audio', audioHandler);

    const fakeAudioBase64 = btoa('fake-audio-data');
    ws.simulateMessage({
      serverContent: {
        modelTurn: {
          parts: [{
            inlineData: {
              mimeType: 'audio/pcm;rate=24000',
              data: fakeAudioBase64,
            },
          }],
        },
      },
    });

    expect(audioHandler).toHaveBeenCalledWith(
      expect.objectContaining({ mimeType: 'audio/pcm;rate=24000' })
    );
  });

  it('transitions to disconnected state on close', async () => {
    const connectPromise = client.connect(TEST_CONFIG);
    const ws = MockWebSocket.instances[0];
    ws.simulateOpen();
    ws.simulateMessage({ setupComplete: {} });
    await connectPromise;

    const disconnectHandler = vi.fn();
    client.on('disconnected', disconnectHandler);

    ws.simulateClose(1000, 'normal');
    expect(client.state).toBe('disconnected');
    expect(disconnectHandler).toHaveBeenCalled();
  });
});
