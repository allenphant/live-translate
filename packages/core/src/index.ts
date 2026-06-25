export { GeminiLiveClient } from './gemini/client.js';
export type {
  GeminiSessionConfig,
  GeminiAudioEvent,
  GeminiTextEvent,
  GeminiClientState,
} from './gemini/types.js';

export {
  AudioChunker,
  float32ToPcm16,
  pcm16ToFloat32,
  resample,
} from './audio/processor.js';

export { TranscriptManager } from './transcript/manager.js';
export { formatMarkdown, formatSRT } from './transcript/formatter.js';
export type { Utterance, TranscriptExportOptions } from './transcript/types.js';

export { TranslationEngine } from './translation/engine.js';
export type { TranslationEngineConfig } from './translation/engine.js';

export const VERSION = '0.1.0';
