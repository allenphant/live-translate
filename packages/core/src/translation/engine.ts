import { GeminiLiveClient } from '../gemini/client.js';
import type { GeminiTextEvent, GeminiAudioEvent } from '../gemini/types.js';
import { AudioChunker } from '../audio/processor.js';
import { TranscriptManager } from '../transcript/manager.js';

export interface TranslationEngineConfig {
  apiKey: string;
  model: string;
  myLanguage: string;
  theirLanguage: string;
  voiceName?: string;
}

type EngineEventMap = {
  mySubtitle: GeminiTextEvent;
  theirSubtitle: GeminiTextEvent;
  myTranslatedAudio: GeminiAudioEvent;
  theirTranslatedAudio: GeminiAudioEvent;
  error: { session: 'A' | 'B'; error: Error };
  started: void;
  stopped: void;
};

type EngineHandler<T> = (data: T) => void;

export class TranslationEngine {
  private sessionA: GeminiLiveClient;
  private sessionB: GeminiLiveClient;
  private chunkerA: AudioChunker;
  private chunkerB: AudioChunker;
  private config: TranslationEngineConfig;
  private listeners = new Map<string, Set<EngineHandler<any>>>();
  private sessionStartTime = 0;

  private currentTextA = '';
  private currentTextB = '';
  private turnStartA = 0;
  private turnStartB = 0;

  readonly transcript: TranscriptManager;
  isActive = false;

  constructor(config: TranslationEngineConfig) {
    this.config = config;
    this.sessionA = new GeminiLiveClient();
    this.sessionB = new GeminiLiveClient();
    this.chunkerA = new AudioChunker({ sampleRate: 16000, chunkMs: 100 });
    this.chunkerB = new AudioChunker({ sampleRate: 16000, chunkMs: 100 });
    this.transcript = new TranscriptManager();
  }

  on<K extends keyof EngineEventMap>(event: K, handler: EngineHandler<EngineEventMap[K]>): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(handler);
  }

  off<K extends keyof EngineEventMap>(event: K, handler: EngineHandler<EngineEventMap[K]>): void {
    this.listeners.get(event)?.delete(handler);
  }

  private emit<K extends keyof EngineEventMap>(event: K, data: EngineEventMap[K]): void {
    this.listeners.get(event)?.forEach((h) => h(data));
  }

  async start(): Promise<void> {
    this.sessionStartTime = Date.now();
    this.turnStartA = 0;
    this.turnStartB = 0;

    // Session A (my voice → their language)
    this.sessionA.on('text', (e: GeminiTextEvent) => {
      this.emit('mySubtitle', e);
      if (e.text) {
        if (!this.currentTextA) {
          this.turnStartA = Date.now() - this.sessionStartTime;
        }
        this.currentTextA += e.text;
      }
      if (e.isFinal && this.currentTextA) {
        this.transcript.addUtterance({
          speaker: 'me',
          originalLang: this.config.myLanguage,
          originalText: '',
          translatedText: this.currentTextA,
          startTime: this.turnStartA,
          endTime: Date.now() - this.sessionStartTime,
          isFinal: true,
        });
        this.currentTextA = '';
      }
    });

    this.sessionA.on('audio', (e: GeminiAudioEvent) => this.emit('myTranslatedAudio', e));
    this.sessionA.on('error', (e) => this.emit('error', { session: 'A', error: e.error }));

    // Session B (their voice → my language)
    this.sessionB.on('text', (e: GeminiTextEvent) => {
      this.emit('theirSubtitle', e);
      if (e.text) {
        if (!this.currentTextB) {
          this.turnStartB = Date.now() - this.sessionStartTime;
        }
        this.currentTextB += e.text;
      }
      if (e.isFinal && this.currentTextB) {
        this.transcript.addUtterance({
          speaker: 'them',
          originalLang: this.config.theirLanguage,
          originalText: '',
          translatedText: this.currentTextB,
          startTime: this.turnStartB,
          endTime: Date.now() - this.sessionStartTime,
          isFinal: true,
        });
        this.currentTextB = '';
      }
    });

    this.sessionB.on('audio', (e: GeminiAudioEvent) => this.emit('theirTranslatedAudio', e));
    this.sessionB.on('error', (e) => this.emit('error', { session: 'B', error: e.error }));

    await Promise.all([
      this.sessionA.connect({
        apiKey: this.config.apiKey,
        model: this.config.model,
        sourceLanguage: this.config.myLanguage,
        targetLanguage: this.config.theirLanguage,
        responseModalities: ['AUDIO', 'TEXT'],
        voiceName: this.config.voiceName,
      }),
      this.sessionB.connect({
        apiKey: this.config.apiKey,
        model: this.config.model,
        sourceLanguage: this.config.theirLanguage,
        targetLanguage: this.config.myLanguage,
        responseModalities: ['AUDIO', 'TEXT'],
        voiceName: this.config.voiceName,
      }),
    ]);

    this.isActive = true;
    this.emit('started', undefined as any);
  }

  stop(): void {
    this.sessionA.disconnect();
    this.sessionB.disconnect();
    this.isActive = false;
    this.emit('stopped', undefined as any);
  }

  feedMyAudio(samples: Float32Array, sampleRate: number): void {
    const chunks = this.chunkerA.process(samples, sampleRate);
    for (const chunk of chunks) this.sessionA.sendAudio(chunk);
  }

  feedTheirAudio(samples: Float32Array, sampleRate: number): void {
    const chunks = this.chunkerB.process(samples, sampleRate);
    for (const chunk of chunks) this.sessionB.sendAudio(chunk);
  }
}
