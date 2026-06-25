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
  private sessionA!: GeminiLiveClient;
  private sessionB!: GeminiLiveClient;
  private chunkerA: AudioChunker;
  private chunkerB: AudioChunker;
  private config: TranslationEngineConfig;
  private listeners = new Map<string, Set<EngineHandler<any>>>();
  private sessionStartTime = 0;

  readonly transcript: TranscriptManager;
  isActive = false;

  constructor(config: TranslationEngineConfig) {
    this.config = config;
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

  private setupSession(
    role: 'me' | 'them',
    sourceLang: string,
    subtitleEvent: 'mySubtitle' | 'theirSubtitle',
    audioEvent: 'myTranslatedAudio' | 'theirTranslatedAudio',
    sessionType: 'A' | 'B'
  ): GeminiLiveClient {
    const session = new GeminiLiveClient();
    let currentText = '';
    let turnStart = 0;

    session.on('text', (e: GeminiTextEvent) => {
      this.emit(subtitleEvent, e);
      if (e.text) {
        if (!currentText) {
          turnStart = Date.now() - this.sessionStartTime;
        }
        currentText += e.text;
      }
      if (e.isFinal && currentText) {
        this.transcript.addUtterance({
          speaker: role,
          originalLang: sourceLang,
          originalText: '',
          translatedText: currentText,
          startTime: turnStart,
          endTime: Date.now() - this.sessionStartTime,
          isFinal: true,
        });
        currentText = '';
      }
    });

    session.on('audio', (e: GeminiAudioEvent) => this.emit(audioEvent, e));
    session.on('error', (e) => this.emit('error', { session: sessionType, error: e.error }));

    return session;
  }

  async start(): Promise<void> {
    this.sessionStartTime = Date.now();

    // Session A (my voice → their language)
    this.sessionA = this.setupSession(
      'me',
      this.config.myLanguage,
      'mySubtitle',
      'myTranslatedAudio',
      'A'
    );

    // Session B (their voice → my language)
    this.sessionB = this.setupSession(
      'them',
      this.config.theirLanguage,
      'theirSubtitle',
      'theirTranslatedAudio',
      'B'
    );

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
    if (this.sessionA) this.sessionA.disconnect();
    if (this.sessionB) this.sessionB.disconnect();
    this.isActive = false;
    this.emit('stopped', undefined as any);
  }

  feedMyAudio(samples: Float32Array, sampleRate: number): void {
    if (!this.isActive || !this.sessionA) return;
    const chunks = this.chunkerA.process(samples, sampleRate);
    for (const chunk of chunks) this.sessionA.sendAudio(chunk);
  }

  feedTheirAudio(samples: Float32Array, sampleRate: number): void {
    if (!this.isActive || !this.sessionB) return;
    const chunks = this.chunkerB.process(samples, sampleRate);
    for (const chunk of chunks) this.sessionB.sendAudio(chunk);
  }
}
