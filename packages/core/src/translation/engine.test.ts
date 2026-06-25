import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TranslationEngine } from './engine.js';
import { GeminiLiveClient } from '../gemini/client.js';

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

  it('starts both sessions on start() and connects with expected config', async () => {
    engine = new TranslationEngine({
      apiKey: 'test-key',
      model: 'gemini-2.0-flash-live-001',
      myLanguage: 'zh-TW',
      theirLanguage: 'en-US',
      voiceName: 'Puck',
    });

    await engine.start();
    expect(engine.isActive).toBe(true);

    expect(GeminiLiveClient).toHaveBeenCalledTimes(2);
    
    // Get the created instances
    const sessionA = vi.mocked(GeminiLiveClient).mock.results[0].value;
    const sessionB = vi.mocked(GeminiLiveClient).mock.results[1].value;

    expect(sessionA.connect).toHaveBeenCalledWith({
      apiKey: 'test-key',
      model: 'gemini-2.0-flash-live-001',
      sourceLanguage: 'zh-TW',
      targetLanguage: 'en-US',
      responseModalities: ['AUDIO', 'TEXT'],
      voiceName: 'Puck',
    });

    expect(sessionB.connect).toHaveBeenCalledWith({
      apiKey: 'test-key',
      model: 'gemini-2.0-flash-live-001',
      sourceLanguage: 'en-US',
      targetLanguage: 'zh-TW',
      responseModalities: ['AUDIO', 'TEXT'],
      voiceName: 'Puck',
    });
  });

  it('exposes transcript manager', () => {
    engine = new TranslationEngine({
      apiKey: 'test-key', model: 'gemini-2.0-flash-live-001',
      myLanguage: 'zh-TW', theirLanguage: 'en-US',
    });
    expect(engine.transcript).toBeDefined();
  });

  it('feeds audio to sessionA when active', async () => {
    engine = new TranslationEngine({
      apiKey: 'test-key', model: 'gemini-2.0-flash-live-001',
      myLanguage: 'zh-TW', theirLanguage: 'en-US',
    });

    // Should not feed when inactive
    engine.feedMyAudio(new Float32Array(1600), 16000);
    expect(engine.isActive).toBe(false);

    await engine.start();
    const sessionA = vi.mocked(GeminiLiveClient).mock.results[0].value;
    
    engine.feedMyAudio(new Float32Array(1600), 16000); // 100ms chunk
    expect(sessionA.sendAudio).toHaveBeenCalled();
  });

  it('feeds audio to sessionB when active', async () => {
    engine = new TranslationEngine({
      apiKey: 'test-key', model: 'gemini-2.0-flash-live-001',
      myLanguage: 'zh-TW', theirLanguage: 'en-US',
    });

    await engine.start();
    const sessionB = vi.mocked(GeminiLiveClient).mock.results[1].value;
    
    engine.feedTheirAudio(new Float32Array(1600), 16000); // 100ms chunk
    expect(sessionB.sendAudio).toHaveBeenCalled();
  });

  it('emits events and adds utterance to transcript on final text', async () => {
    engine = new TranslationEngine({
      apiKey: 'test-key', model: 'gemini-2.0-flash-live-001',
      myLanguage: 'zh-TW', theirLanguage: 'en-US',
    });

    const mySubtitleSpy = vi.fn();
    engine.on('mySubtitle', mySubtitleSpy);
    
    await engine.start();
    
    const sessionA = vi.mocked(GeminiLiveClient).mock.results[0].value;
    
    // Find the text event handler
    const textHandlerCall = sessionA.on.mock.calls.find((call: any[]) => call[0] === 'text');
    expect(textHandlerCall).toBeDefined();
    const textHandler = textHandlerCall[1];

    const event = { text: 'Hello world', isFinal: true };
    textHandler(event);

    expect(mySubtitleSpy).toHaveBeenCalledWith(event);
    
    const utterances = engine.transcript.getAll();
    expect(utterances.length).toBe(1);
    expect(utterances[0].speaker).toBe('me');
    expect(utterances[0].translatedText).toBe('Hello world');
    expect(utterances[0].isFinal).toBe(true);
  });
});
