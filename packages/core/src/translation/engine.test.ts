import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TranslationEngine } from './engine.js';

// Simple mock for GeminiLiveClient to avoid full WS mocking here
vi.mock('../gemini/client.js', () => {
  return {
    GeminiLiveClient: vi.fn().mockImplementation(() => ({
      on: vi.fn(),
      off: vi.fn(),
      connect: vi.fn().mockResolvedValue(undefined),
      disconnect: vi.fn(),
      sendAudio: vi.fn(),
      state: 'idle',
    })),
  };
});

describe('TranslationEngine', () => {
  let engine: TranslationEngine;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    engine?.stop();
  });

  it('starts both sessions on start()', async () => {
    engine = new TranslationEngine({
      apiKey: 'test-key',
      model: 'gemini-2.0-flash-live-001',
      myLanguage: 'zh-TW',
      theirLanguage: 'en-US',
    });

    await engine.start();
    expect(engine.isActive).toBe(true);
    // Since we mocked the client, we just verify the state changes
  });

  it('exposes transcript manager', () => {
    engine = new TranslationEngine({
      apiKey: 'test-key', model: 'gemini-2.0-flash-live-001',
      myLanguage: 'zh-TW', theirLanguage: 'en-US',
    });
    expect(engine.transcript).toBeDefined();
  });
});
