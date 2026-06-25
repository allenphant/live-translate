// packages/core/src/gemini/types.ts

export interface GeminiSessionConfig {
  apiKey: string;
  model: string;                    // e.g. "gemini-2.0-flash-live-001"
  sourceLanguage: string;           // e.g. "zh-TW"
  targetLanguage: string;           // e.g. "en-US"
  responseModalities: ('AUDIO' | 'TEXT')[];
  voiceName?: string;               // e.g. "Kore", "Puck"
  systemInstruction?: string;
}

export interface GeminiAudioEvent {
  data: ArrayBuffer;                // 24kHz 16-bit PCM
  mimeType: string;
}

export interface GeminiTextEvent {
  text: string;
  isFinal: boolean;
}

export interface GeminiSetupMessage {
  setup: {
    model: string;
    generationConfig: {
      responseModalities: string[];
      speechConfig?: {
        voiceConfig?: {
          prebuiltVoiceConfig?: {
            voiceName: string;
          };
        };
        languageCode?: string;
      };
    };
    systemInstruction?: {
      parts: Array<{ text: string }>;
    };
  };
}

export interface GeminiRealtimeInputMessage {
  realtimeInput: {
    mediaChunks: Array<{
      mimeType: string;
      data: string;             // base64-encoded PCM
    }>;
  };
}

export type GeminiClientState = 'idle' | 'connecting' | 'connected' | 'disconnected' | 'error';
