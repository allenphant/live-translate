// packages/core/src/gemini/client.ts
import type {
  GeminiSessionConfig,
  GeminiSetupMessage,
  GeminiRealtimeInputMessage,
  GeminiClientState,
  GeminiAudioEvent,
  GeminiTextEvent,
} from './types.js';

const GEMINI_WS_ENDPOINT =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

type EventMap = {
  audio: GeminiAudioEvent;
  text: GeminiTextEvent;
  connected: void;
  disconnected: { reason: string };
  error: { error: Error };
};

type EventHandler<T> = (data: T) => void;

export class GeminiLiveClient {
  private ws: WebSocket | null = null;
  private config: GeminiSessionConfig | null = null;
  private listeners = new Map<string, Set<EventHandler<any>>>();
  private connectResolve: (() => void) | null = null;
  private connectReject: ((err: Error) => void) | null = null;

  state: GeminiClientState = 'idle';

  on<K extends keyof EventMap>(event: K, handler: EventHandler<EventMap[K]>): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(handler);
  }

  off<K extends keyof EventMap>(event: K, handler: EventHandler<EventMap[K]>): void {
    this.listeners.get(event)?.delete(handler);
  }

  private emit<K extends keyof EventMap>(event: K, data: EventMap[K]): void {
    this.listeners.get(event)?.forEach((handler) => handler(data));
  }

  async connect(config: GeminiSessionConfig): Promise<void> {
    if (this.state === 'connected' || this.state === 'connecting') {
      throw new Error(`Cannot connect: client is ${this.state}`);
    }

    this.config = config;
    this.state = 'connecting';

    const url = `${GEMINI_WS_ENDPOINT}?key=${config.apiKey}`;
    this.ws = new WebSocket(url);

    return new Promise<void>((resolve, reject) => {
      this.connectResolve = resolve;
      this.connectReject = reject;

      this.ws!.onopen = () => {
        this.sendSetupMessage();
      };

      this.ws!.onmessage = (event: MessageEvent | { data: string }) => {
        const data = typeof event === 'object' && 'data' in event ? event.data : event;
        this.handleMessage(typeof data === 'string' ? data : String(data));
      };

      this.ws!.onclose = (event: CloseEvent | { code: number; reason: string }) => {
        this.state = 'disconnected';
        const reason = 'reason' in event ? event.reason : 'unknown';
        this.emit('disconnected', { reason });

        if (this.connectReject) {
          this.connectReject(new Error(`WebSocket closed: ${reason}`));
          this.connectResolve = null;
          this.connectReject = null;
        }
      };

      this.ws!.onerror = (event: Event | Error) => {
        const error = event instanceof Error ? event : new Error('WebSocket error');
        this.state = 'error';
        this.emit('error', { error });

        if (this.connectReject) {
          this.connectReject(error);
          this.connectResolve = null;
          this.connectReject = null;
        }
      };
    });
  }

  sendAudio(chunk: ArrayBuffer): void {
    if (this.state !== 'connected' || !this.ws) {
      return; // silently drop if not connected
    }

    const base64 = arrayBufferToBase64(chunk);
    const message: GeminiRealtimeInputMessage = {
      realtimeInput: {
        mediaChunks: [{
          mimeType: 'audio/pcm;rate=16000',
          data: base64,
        }],
      },
    };

    this.ws.send(JSON.stringify(message));
  }

  disconnect(): void {
    if (this.connectReject) {
      this.connectReject(new Error('Client disconnected'));
      this.connectResolve = null;
      this.connectReject = null;
    }
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      ws.close();
    }
  }

  private sendSetupMessage(): void {
    if (!this.ws || !this.config) return;

    const systemPrompt = this.config.systemInstruction ||
      `You are a real-time interpreter. Listen to speech in ${this.config.sourceLanguage} and translate it to ${this.config.targetLanguage}. Output both translated audio and a text transcript of the translation. Be natural and accurate.`;

    const setup: GeminiSetupMessage = {
      setup: {
        model: `models/${this.config.model}`,
        generationConfig: {
          responseModalities: this.config.responseModalities.map(m => m.toString()),
          speechConfig: {
            voiceConfig: this.config.voiceName ? {
              prebuiltVoiceConfig: {
                voiceName: this.config.voiceName,
              },
            } : undefined,
            languageCode: this.config.targetLanguage,
          },
        },
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
      },
    };

    this.ws.send(JSON.stringify(setup));
  }

  private handleMessage(raw: string): void {
    let msg: Record<string, any>;
    try {
      msg = JSON.parse(raw);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.emit('error', { error: new Error('Failed to parse message', { cause: error }) });
      return; // ignore non-JSON messages
    }

    // Setup completion
    if (msg.setupComplete) {
      this.state = 'connected';
      this.emit('connected', undefined as any);
      if (this.connectResolve) {
        this.connectResolve();
        this.connectResolve = null;
        this.connectReject = null;
      }
      return;
    }

    // Server content (model responses)
    if (msg.serverContent?.modelTurn?.parts) {
      for (const part of msg.serverContent.modelTurn.parts) {
        if (part.text) {
          this.emit('text', {
            text: part.text,
            isFinal: msg.serverContent.turnComplete ?? false,
          });
        }

        if (part.inlineData) {
          const binary = base64ToArrayBuffer(part.inlineData.data);
          this.emit('audio', {
            data: binary,
            mimeType: part.inlineData.mimeType,
          });
        }
      }
    }

    // Turn complete indicator (sometimes text doesn't end with isFinal in the part itself)
    if (msg.serverContent?.turnComplete) {
      // Emit a final text event to signal turn completion if no parts had text
      const hasTextPart = msg.serverContent.modelTurn?.parts?.some((p: any) => p.text) ?? false;
      if (!hasTextPart) {
          this.emit('text', { text: '', isFinal: true });
      }
    }
  }
}

// -- Utility functions --

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  if (typeof btoa === 'function') {
    // Browser environment
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }
  // Node.js environment fallback
  // @ts-ignore
  return Buffer.from(buffer).toString('base64');
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }
  // @ts-ignore
  const buf = Buffer.from(base64, 'base64');
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}
