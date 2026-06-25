# Phase 1: Core Engine + Chrome Extension — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the shared core translation engine and a Chrome Extension that provides real-time bidirectional translation subtitles inside Google Meet.

**Architecture:** Monorepo with pnpm workspace. `packages/core` contains the Gemini Live API client, audio processing, and transcript management. `apps/extension` is a Chrome Manifest V3 extension that captures tab audio + microphone, sends both to separate Gemini sessions, and injects translated subtitles into the Meet DOM. An Offscreen Document handles audio processing and WebSocket connections (since Service Workers cannot access `AudioContext` or maintain persistent WebSocket connections).

**Tech Stack:** TypeScript, pnpm workspace, `@google/genai` SDK (or raw WebSocket), Chrome Extension Manifest V3, Web Audio API (AudioWorklet), Vite (for building extension)

## Global Constraints

- Node.js ≥ 20
- TypeScript strict mode
- pnpm as package manager (no npm/yarn)
- Chrome Extension Manifest V3 (no V2)
- Gemini Live API model: `gemini-2.0-flash-live-001` (or latest live-enabled model)
- Audio format: 16kHz 16-bit mono PCM input, 24kHz 16-bit mono PCM output
- Target languages for POC: `zh-TW` ↔ `en-US`
- No external translation APIs — Gemini handles both STT and translation
- All shared code in `packages/core`, no code duplication between apps

---

### Task 1: Monorepo Scaffolding

**Files:**
- Create: `package.json` (root workspace)
- Create: `pnpm-workspace.yaml`
- Create: `tsconfig.base.json`
- Create: `packages/core/package.json`
- Create: `packages/core/tsconfig.json`
- Create: `packages/core/src/index.ts`
- Create: `apps/extension/package.json`
- Create: `apps/extension/tsconfig.json`
- Create: `.gitignore`

**Interfaces:**
- Consumes: nothing (first task)
- Produces: Working monorepo that builds with `pnpm install && pnpm -r build`

- [ ] **Step 1: Create root workspace files**

```json
// package.json
{
  "name": "live-translate",
  "private": true,
  "scripts": {
    "build": "pnpm -r build",
    "dev": "pnpm -r --parallel dev",
    "clean": "pnpm -r clean",
    "typecheck": "pnpm -r typecheck"
  },
  "engines": {
    "node": ">=20"
  }
}
```

```yaml
# pnpm-workspace.yaml
packages:
  - 'packages/*'
  - 'apps/*'
```

```json
// tsconfig.base.json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "outDir": "./dist",
    "rootDir": "./src"
  }
}
```

- [ ] **Step 2: Create packages/core skeleton**

```json
// packages/core/package.json
{
  "name": "@live-translate/core",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js"
    }
  },
  "scripts": {
    "build": "tsc",
    "dev": "tsc --watch",
    "clean": "rm -rf dist",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "devDependencies": {
    "typescript": "^5.8.0",
    "vitest": "^3.2.0"
  }
}
```

```json
// packages/core/tsconfig.json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src"
  },
  "include": ["src/**/*"]
}
```

```typescript
// packages/core/src/index.ts
export const VERSION = '0.1.0';
```

- [ ] **Step 3: Create apps/extension skeleton**

```json
// apps/extension/package.json
{
  "name": "@live-translate/extension",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite build --watch --mode development",
    "build": "vite build",
    "clean": "rm -rf dist",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@live-translate/core": "workspace:*"
  },
  "devDependencies": {
    "typescript": "^5.8.0",
    "vite": "^6.0.0"
  }
}
```

```json
// apps/extension/tsconfig.json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src",
    "lib": ["ES2022", "DOM"]
  },
  "include": ["src/**/*"]
}
```

- [ ] **Step 4: Create .gitignore**

```gitignore
node_modules/
dist/
*.tsbuildinfo
.DS_Store
.env
.env.local
```

- [ ] **Step 5: Verify monorepo builds**

Run: `pnpm install && pnpm build`
Expected: Both packages compile without errors.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "chore: scaffold monorepo with pnpm workspace"
```

---

### Task 2: Core — Gemini Live API Client

**Files:**
- Create: `packages/core/src/gemini/types.ts`
- Create: `packages/core/src/gemini/client.ts`
- Create: `packages/core/src/gemini/client.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `GeminiLiveClient` class with methods:
    - `connect(config: GeminiSessionConfig): Promise<void>`
    - `sendAudio(chunk: ArrayBuffer): void`
    - `disconnect(): void`
  - Events (via `EventTarget` or EventEmitter-like class):
    - `'audio'`: `{ data: ArrayBuffer, mimeType: string }`
    - `'text'`: `{ text: string, isFinal: boolean }`
    - `'connected'`: `void`
    - `'disconnected'`: `{ reason: string }`
    - `'error'`: `{ error: Error }`
  - `GeminiSessionConfig` type

- [ ] **Step 1: Define types**

```typescript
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
```

- [ ] **Step 2: Write failing test for client connection lifecycle**

```typescript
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
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `cd packages/core && npx vitest run src/gemini/client.test.ts`
Expected: FAIL — `GeminiLiveClient` not found

- [ ] **Step 4: Implement GeminiLiveClient**

```typescript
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
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.state = 'idle';
    this.connectResolve = null;
    this.connectReject = null;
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
    } catch {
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
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `cd packages/core && npx vitest run src/gemini/client.test.ts`
Expected: All 6 tests PASS

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/gemini/
git commit -m "feat(core): add GeminiLiveClient with WebSocket connection and event handling"
```

---

### Task 3: Core — Audio Processor

**Files:**
- Create: `packages/core/src/audio/processor.ts`
- Create: `packages/core/src/audio/processor.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `AudioChunker` class: buffers incoming Float32Array audio and emits fixed-size PCM chunks
    - `constructor(options: { sampleRate: number; chunkMs: number })`
    - `process(samples: Float32Array, inputSampleRate: number): ArrayBuffer[]`
    - `flush(): ArrayBuffer | null`
  - `float32ToPcm16(samples: Float32Array): ArrayBuffer` — converts Float32 [-1,1] to Int16 PCM
  - `pcm16ToFloat32(pcm: ArrayBuffer): Float32Array` — converts Int16 PCM to Float32 [-1,1]
  - `resample(samples: Float32Array, fromRate: number, toRate: number): Float32Array`

- [ ] **Step 1: Write failing tests**

```typescript
// packages/core/src/audio/processor.test.ts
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd packages/core && npx vitest run src/audio/processor.test.ts`
Expected: FAIL — modules not found

- [ ] **Step 3: Implement audio processor**

```typescript
// packages/core/src/audio/processor.ts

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
 * Simple linear interpolation resampler.
 */
export function resample(
  samples: Float32Array,
  fromRate: number,
  toRate: number,
): Float32Array {
  if (fromRate === toRate) {
    return new Float32Array(samples);
  }

  const ratio = fromRate / toRate;
  const outputLength = Math.round(samples.length / ratio);
  const output = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i++) {
    const srcIndex = i * ratio;
    const srcFloor = Math.floor(srcIndex);
    const srcCeil = Math.min(srcFloor + 1, samples.length - 1);
    const frac = srcIndex - srcFloor;
    output[i] = samples[srcFloor] * (1 - frac) + samples[srcCeil] * frac;
  }

  return output;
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

  constructor(options: { sampleRate: number; chunkMs: number }) {
    this.targetSampleRate = options.sampleRate;
    this.chunkSamples = (options.sampleRate * options.chunkMs) / 1000;
    this.buffer = new Float32Array(this.targetSampleRate); // 1 sec buffer
  }

  /**
   * Process incoming audio samples, resample to target rate,
   * and return zero or more complete PCM chunks.
   */
  process(samples: Float32Array, inputSampleRate: number): ArrayBuffer[] {
    const resampled = resample(samples, inputSampleRate, this.targetSampleRate);
    this.appendToBuffer(resampled);
    return this.drainChunks();
  }

  /**
   * Flush any remaining buffered audio as a (possibly short) PCM chunk.
   */
  flush(): ArrayBuffer | null {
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
    while (this.writePos >= this.chunkSamples) {
      const chunk = this.buffer.slice(0, this.chunkSamples);
      chunks.push(float32ToPcm16(chunk));

      const remaining = this.buffer.slice(this.chunkSamples, this.writePos);
      this.buffer.set(remaining, 0);
      this.writePos -= this.chunkSamples;
    }
    return chunks;
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd packages/core && npx vitest run src/audio/processor.test.ts`
Expected: All tests PASS

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/audio/
git commit -m "feat(core): add audio processor with resample, PCM conversion, and chunking"
```

---

### Task 4: Core — Transcript Manager

**Files:**
- Create: `packages/core/src/transcript/types.ts`
- Create: `packages/core/src/transcript/manager.ts`
- Create: `packages/core/src/transcript/formatter.ts`
- Create: `packages/core/src/transcript/manager.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `TranscriptManager` class
  - `Utterance` type
  - `formatMarkdown(utterances: Utterance[]): string`
  - `formatSRT(utterances: Utterance[]): string`

- [ ] **Step 1: Define types**

```typescript
// packages/core/src/transcript/types.ts

export interface Utterance {
  id: string;
  speaker: 'me' | 'them';
  originalLang: string;
  originalText: string;
  translatedText: string;
  startTime: number;          // ms from session start
  endTime: number;
  isFinal: boolean;
}

export interface TranscriptExportOptions {
  format: 'markdown' | 'srt' | 'txt';
  includeOriginal: boolean;
  includeTranslation: boolean;
}
```

- [ ] **Step 2: Write failing tests**

```typescript
// packages/core/src/transcript/manager.test.ts
import { describe, it, expect, vi } from 'vitest';
import { TranscriptManager } from './manager.js';
import { formatMarkdown, formatSRT } from './formatter.js';

describe('TranscriptManager', () => {
  it('adds an utterance and assigns an id', () => {
    const tm = new TranscriptManager();
    const u = tm.addUtterance({
      speaker: 'them',
      originalLang: 'en-US',
      originalText: 'Hello',
      translatedText: '你好',
      startTime: 0,
      endTime: 1500,
      isFinal: true,
    });
    expect(u.id).toBeDefined();
    expect(typeof u.id).toBe('string');
    expect(tm.getAll()).toHaveLength(1);
    expect(tm.getAll()[0].translatedText).toBe('你好');
  });

  it('updates an existing utterance', () => {
    const tm = new TranscriptManager();
    const u = tm.addUtterance({
      speaker: 'me', originalLang: 'zh-TW',
      originalText: '你', translatedText: 'You',
      startTime: 0, endTime: 500, isFinal: false,
    });

    tm.updateUtterance(u.id, {
      originalText: '你好嗎',
      translatedText: 'How are you',
      endTime: 2000,
      isFinal: true,
    });

    const updated = tm.getAll()[0];
    expect(updated.originalText).toBe('你好嗎');
    expect(updated.isFinal).toBe(true);
  });

  it('clears all utterances', () => {
    const tm = new TranscriptManager();
    tm.addUtterance({
      speaker: 'them', originalLang: 'en-US', originalText: 'A', translatedText: 'A翻譯',
      startTime: 0, endTime: 500, isFinal: true,
    });
    expect(tm.getAll()).toHaveLength(1);
    tm.clear();
    expect(tm.getAll()).toHaveLength(0);
  });
});

describe('formatMarkdown', () => {
  it('formats utterances as markdown', () => {
    const utterances = [
      {
        id: '1', speaker: 'them' as const, originalLang: 'en-US',
        originalText: 'Hello', translatedText: '你好',
        startTime: 0, endTime: 1500, isFinal: true,
      }
    ];
    const md = formatMarkdown(utterances);
    expect(md).toContain('00:00:00');
    expect(md).toContain('Hello');
    expect(md).toContain('你好');
  });
});

describe('formatSRT', () => {
  it('formats utterances as SRT', () => {
    const utterances = [
      {
        id: '1', speaker: 'them' as const, originalLang: 'en-US',
        originalText: 'Hello', translatedText: '你好',
        startTime: 1000, endTime: 3000, isFinal: true,
      }
    ];
    const srt = formatSRT(utterances);
    expect(srt).toContain('1');
    expect(srt).toContain('00:00:01,000 --> 00:00:03,000');
    expect(srt).toContain('你好');
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `cd packages/core && npx vitest run src/transcript/manager.test.ts`
Expected: FAIL

- [ ] **Step 4: Implement TranscriptManager**

```typescript
// packages/core/src/transcript/manager.ts
import type { Utterance } from './types.js';

type TranscriptEvent = 'utterance' | 'update' | 'clear';
type TranscriptHandler = (data: any) => void;

let nextId = 1;

export class TranscriptManager {
  private utterances: Utterance[] = [];
  private listeners = new Map<TranscriptEvent, Set<TranscriptHandler>>();

  on(event: TranscriptEvent, handler: TranscriptHandler): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(handler);
  }

  off(event: TranscriptEvent, handler: TranscriptHandler): void {
    this.listeners.get(event)?.delete(handler);
  }

  private emit(event: TranscriptEvent, data: any): void {
    this.listeners.get(event)?.forEach((h) => h(data));
  }

  addUtterance(input: Omit<Utterance, 'id'>): Utterance {
    const utterance: Utterance = {
      ...input,
      id: `u_${nextId++}`,
    };
    this.utterances.push(utterance);
    this.emit('utterance', utterance);
    return utterance;
  }

  updateUtterance(id: string, updates: Partial<Utterance>): void {
    const idx = this.utterances.findIndex((u) => u.id === id);
    if (idx === -1) return;

    this.utterances[idx] = { ...this.utterances[idx], ...updates, id };
    this.emit('update', this.utterances[idx]);
  }

  getAll(): Utterance[] {
    return [...this.utterances];
  }

  clear(): void {
    this.utterances = [];
    this.emit('clear', undefined);
  }
}
```

- [ ] **Step 5: Implement formatters**

```typescript
// packages/core/src/transcript/formatter.ts
import type { Utterance } from './types.js';

function msToTimestamp(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
}

function msToSRTTimestamp(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const millis = ms % 1000;
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)},${pad3(millis)}`;
}

function pad2(n: number): string {
  return n.toString().padStart(2, '0');
}

function pad3(n: number): string {
  return n.toString().padStart(3, '0');
}

export function formatMarkdown(utterances: Utterance[]): string {
  const lines: string[] = ['# Meeting Transcript', ''];

  for (const u of utterances) {
    const ts = msToTimestamp(u.startTime);
    const speaker = u.speaker === 'me' ? 'Me' : 'Them';
    if (u.originalText) {
       lines.push(`**[${ts}] ${speaker}**: ${u.originalText}`);
    }
    lines.push(`> *Translation*: ${u.translatedText}`);
    lines.push('');
  }

  return lines.join('\n');
}

export function formatSRT(utterances: Utterance[]): string {
  const lines: string[] = [];

  utterances.forEach((u, idx) => {
    lines.push(`${idx + 1}`);
    lines.push(`${msToSRTTimestamp(u.startTime)} --> ${msToSRTTimestamp(u.endTime)}`);
    lines.push(u.translatedText);
    lines.push('');
  });

  return lines.join('\n');
}
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `cd packages/core && npx vitest run src/transcript/manager.test.ts`
Expected: All tests PASS

- [ ] **Step 7: Update packages/core/src/index.ts to export APIs**

```typescript
// packages/core/src/index.ts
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

export const VERSION = '0.1.0';
```

- [ ] **Step 8: Commit**

```bash
git add packages/core/src/
git commit -m "feat(core): add transcript manager and formatters (markdown, SRT)"
```

---

### Task 5: Core — Translation Engine (Bidirectional Session Coordinator)

**Files:**
- Create: `packages/core/src/translation/engine.ts`
- Create: `packages/core/src/translation/engine.test.ts`

**Interfaces:**
- Consumes:
  - `GeminiLiveClient` from Task 2
  - `AudioChunker` from Task 3
  - `TranscriptManager` from Task 4
- Produces:
  - `TranslationEngine` class coordinating two Gemini sessions

- [ ] **Step 1: Write failing tests**

```typescript
// packages/core/src/translation/engine.test.ts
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd packages/core && npx vitest run src/translation/engine.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement TranslationEngine**

```typescript
// packages/core/src/translation/engine.ts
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd packages/core && npx vitest run src/translation/engine.test.ts`
Expected: All tests PASS

- [ ] **Step 5: Export TranslationEngine from core index**

Add to `packages/core/src/index.ts`:
```typescript
export { TranslationEngine } from './translation/engine.js';
export type { TranslationEngineConfig } from './translation/engine.js';
```

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/
git commit -m "feat(core): add TranslationEngine coordinating bidirectional Gemini sessions"
```

---

### Task 6: Extension — Manifest, Build Config, and Popup

**Files:**
- Create: `apps/extension/manifest.json`
- Create: `apps/extension/vite.config.ts`
- Create: `apps/extension/src/popup/index.html`
- Create: `apps/extension/src/popup/popup.ts`
- Create: `apps/extension/src/popup/popup.css`
- Create: `apps/extension/src/shared/storage.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - Working extension structure with popup
  - `StorageManager` with `get/set`

- [ ] **Step 1: Create manifest.json**

```json
// apps/extension/manifest.json
{
  "manifest_version": 3,
  "name": "Live Translate for Google Meet",
  "version": "0.1.0",
  "description": "Real-time bidirectional translation for Google Meet",
  "permissions": [
    "activeTab",
    "tabCapture",
    "offscreen",
    "storage",
    "sidePanel"
  ],
  "host_permissions": [
    "https://meet.google.com/*"
  ],
  "action": {
    "default_popup": "popup/index.html"
  },
  "background": {
    "service_worker": "background/service-worker.js",
    "type": "module"
  },
  "content_scripts": [
    {
      "matches": ["https://meet.google.com/*"],
      "js": ["content/content.js"],
      "css": ["content/content.css"],
      "run_at": "document_idle"
    }
  ],
  "side_panel": {
    "default_path": "sidepanel/index.html"
  }
}
```

- [ ] **Step 2: Create Vite build config**

```typescript
// apps/extension/vite.config.ts
import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: resolve(__dirname, 'src/popup/index.html'),
        'background/service-worker': resolve(__dirname, 'src/background/service-worker.ts'),
        'content/content': resolve(__dirname, 'src/content/content.ts'),
        'offscreen/offscreen': resolve(__dirname, 'src/offscreen/offscreen.html'),
        sidepanel: resolve(__dirname, 'src/sidepanel/index.html'),
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: '[name].[ext]',
      },
    },
    target: 'esnext',
    minify: false,
  }
});
```

- [ ] **Step 3: Create StorageManager**

```typescript
// apps/extension/src/shared/storage.ts

export interface AppSettings {
  apiKey: string;
  myLanguage: string;
  theirLanguage: string;
}

const DEFAULTS: AppSettings = {
  apiKey: '',
  myLanguage: 'zh-TW',
  theirLanguage: 'en-US',
};

export async function getSettings(): Promise<AppSettings> {
  const stored = await chrome.storage.local.get(DEFAULTS);
  return stored as AppSettings;
}

export async function saveSettings(settings: Partial<AppSettings>): Promise<void> {
  await chrome.storage.local.set(settings);
}
```

- [ ] **Step 4: Create popup files**

```html
<!-- apps/extension/src/popup/index.html -->
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <link rel="stylesheet" href="popup.css">
</head>
<body>
  <div class="container">
    <h2>Live Translate</h2>
    <input type="password" id="apiKey" placeholder="Gemini API Key" />
    
    <label>My Language:</label>
    <select id="myLang"><option value="zh-TW">zh-TW</option><option value="en-US">en-US</option></select>
    
    <label>Their Language:</label>
    <select id="theirLang"><option value="en-US">en-US</option><option value="zh-TW">zh-TW</option></select>

    <div id="status">Ready</div>

    <button id="saveBtn">Save Settings</button>
    <button id="startBtn">Start Translation</button>
    <button id="stopBtn" style="display: none;">Stop Translation</button>
  </div>
  <script type="module" src="popup.ts"></script>
</body>
</html>
```

```css
/* apps/extension/src/popup/popup.css */
body { width: 300px; font-family: sans-serif; padding: 10px; background: #222; color: #fff; }
input, select, button { width: 100%; margin-bottom: 10px; padding: 8px; }
#status { margin-bottom: 10px; color: #aaa; }
```

```typescript
// apps/extension/src/popup/popup.ts
import { getSettings, saveSettings } from '../shared/storage.js';

async function init() {
  const settings = await getSettings();
  
  const apiKey = document.getElementById('apiKey') as HTMLInputElement;
  const myLang = document.getElementById('myLang') as HTMLSelectElement;
  const theirLang = document.getElementById('theirLang') as HTMLSelectElement;
  const saveBtn = document.getElementById('saveBtn') as HTMLButtonElement;
  const startBtn = document.getElementById('startBtn') as HTMLButtonElement;
  const stopBtn = document.getElementById('stopBtn') as HTMLButtonElement;
  const status = document.getElementById('status') as HTMLDivElement;

  apiKey.value = settings.apiKey;
  myLang.value = settings.myLanguage;
  theirLang.value = settings.theirLanguage;

  saveBtn.addEventListener('click', async () => {
    await saveSettings({
      apiKey: apiKey.value,
      myLanguage: myLang.value,
      theirLanguage: theirLang.value,
    });
    status.innerText = 'Saved!';
  });

  startBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'START_TRANSLATION' });
  });

  stopBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'STOP_TRANSLATION' });
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'TRANSLATION_STARTED') {
      startBtn.style.display = 'none';
      stopBtn.style.display = 'block';
      status.innerText = 'Translating...';
    } else if (msg.type === 'TRANSLATION_STOPPED') {
      startBtn.style.display = 'block';
      stopBtn.style.display = 'none';
      status.innerText = 'Stopped';
    } else if (msg.type === 'TRANSLATION_ERROR') {
      startBtn.style.display = 'block';
      stopBtn.style.display = 'none';
      status.innerText = 'Error: ' + msg.error;
    }
  });
}

init();
```

- [ ] **Step 5: Create stubs for other entry points**

```typescript
// apps/extension/src/background/service-worker.ts
chrome.runtime.onInstalled.addListener(() => console.log('Installed'));
```
```typescript
// apps/extension/src/content/content.ts
console.log('Content script loaded');
```
```css
/* apps/extension/src/content/content.css */
```
```html
<!-- apps/extension/src/offscreen/offscreen.html -->
<script type="module" src="offscreen.ts"></script>
```
```typescript
// apps/extension/src/offscreen/offscreen.ts
console.log('Offscreen loaded');
```
```html
<!-- apps/extension/src/sidepanel/index.html -->
<body>Sidepanel</body>
```

- [ ] **Step 6: Copy manifest during build**

Add a script in `apps/extension/package.json`:
Update `"build"` script to: `"build": "vite build && cp manifest.json dist/"`

- [ ] **Step 7: Build**

Run: `cd apps/extension && pnpm build`
Expected: Build succeeds

- [ ] **Step 8: Commit**

```bash
git add apps/extension/
git commit -m "feat(extension): scaffold Chrome Extension with popup and Vite build"
```

---

### Task 7: Extension — Offscreen Audio Processing + Service Worker

**Files:**
- Modify: `apps/extension/src/offscreen/offscreen.ts`
- Modify: `apps/extension/src/background/service-worker.ts`

**Interfaces:**
- Consumes:
  - `TranslationEngine` from Task 5
  - `StorageManager` from Task 6
- Produces:
  - Offscreen Document capturing tab and mic audio, feeding `TranslationEngine`
  - Service Worker routing messages

- [ ] **Step 1: Implement Service Worker**

```typescript
// apps/extension/src/background/service-worker.ts
let offscreenReady = false;

async function ensureOffscreen() {
  const existing = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
  });
  if (existing.length > 0) return;

  await chrome.offscreen.createDocument({
    url: 'offscreen/offscreen.html',
    reasons: [chrome.offscreen.Reason.USER_MEDIA],
    justification: 'Audio capture for translation',
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'START_TRANSLATION') {
    ensureOffscreen().then(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return;

      const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
      chrome.runtime.sendMessage({ type: 'TAB_CAPTURE_STREAM_ID', streamId, target: 'offscreen' });
      chrome.runtime.sendMessage({ ...message, target: 'offscreen' });
    });
  } else if (message.type === 'STOP_TRANSLATION') {
    chrome.runtime.sendMessage({ ...message, target: 'offscreen' });
  } else if (['MY_SUBTITLE', 'THEIR_SUBTITLE', 'THEIR_TRANSLATED_AUDIO', 'TRANSLATION_STARTED', 'TRANSLATION_STOPPED', 'TRANSLATION_ERROR'].includes(message.type)) {
    chrome.tabs.query({ url: 'https://meet.google.com/*' }).then((tabs) => {
      for (const tab of tabs) {
        if (tab.id) chrome.tabs.sendMessage(tab.id, message).catch(() => {});
      }
    });
  }
});
```

- [ ] **Step 2: Implement Offscreen Document**

```typescript
// apps/extension/src/offscreen/offscreen.ts
import { TranslationEngine } from '@live-translate/core';
import { getSettings } from '../shared/storage.js';

let engine: TranslationEngine | null = null;
let micStream: MediaStream | null = null;
let tabStream: MediaStream | null = null;
let pendingStreamId: string | null = null;
let micAudioCtx: AudioContext | null = null;
let tabAudioCtx: AudioContext | null = null;

chrome.runtime.onMessage.addListener((message) => {
  if (message.target !== 'offscreen') return;

  if (message.type === 'TAB_CAPTURE_STREAM_ID') pendingStreamId = message.streamId;
  if (message.type === 'START_TRANSLATION') startTranslation();
  if (message.type === 'STOP_TRANSLATION') stopTranslation();
});

async function startTranslation() {
  try {
    const settings = await getSettings();
    if (!settings.apiKey) throw new Error('No API key');

    engine = new TranslationEngine({
      apiKey: settings.apiKey,
      model: 'gemini-2.0-flash-live-001',
      myLanguage: settings.myLanguage,
      theirLanguage: settings.theirLanguage,
    });

    engine.on('mySubtitle', (e) => {
      if (e.text) chrome.runtime.sendMessage({ type: 'MY_SUBTITLE', text: e.text, isFinal: e.isFinal });
    });

    engine.on('theirSubtitle', (e) => {
      if (e.text) chrome.runtime.sendMessage({ type: 'THEIR_SUBTITLE', text: e.text, isFinal: e.isFinal });
    });

    engine.on('theirTranslatedAudio', (e) => {
      const bytes = new Uint8Array(e.data);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
      chrome.runtime.sendMessage({ type: 'THEIR_TRANSLATED_AUDIO', data: btoa(binary), mimeType: e.mimeType });
    });

    await engine.start();

    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    startPipeline(micStream, 'mic');

    if (pendingStreamId) {
      tabStream = await navigator.mediaDevices.getUserMedia({
        audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: pendingStreamId } } as any,
      });
      startPipeline(tabStream, 'tab');
    }

    chrome.runtime.sendMessage({ type: 'TRANSLATION_STARTED' });
  } catch (err: any) {
    chrome.runtime.sendMessage({ type: 'TRANSLATION_ERROR', error: err.message });
  }
}

function startPipeline(stream: MediaStream, source: 'mic' | 'tab') {
  const ctx = new AudioContext({ sampleRate: 16000 });
  if (source === 'mic') micAudioCtx = ctx; else tabAudioCtx = ctx;
  
  const sourceNode = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  
  sourceNode.connect(processor);
  processor.connect(ctx.destination);

  processor.onaudioprocess = (e) => {
    if (!engine?.isActive) return;
    const samples = new Float32Array(e.inputBuffer.getChannelData(0));
    if (source === 'mic') engine.feedMyAudio(samples, ctx.sampleRate);
    else engine.feedTheirAudio(samples, ctx.sampleRate);
  };
}

function stopTranslation() {
  engine?.stop();
  engine = null;
  micStream?.getTracks().forEach(t => t.stop());
  tabStream?.getTracks().forEach(t => t.stop());
  micAudioCtx?.close();
  tabAudioCtx?.close();
  chrome.runtime.sendMessage({ type: 'TRANSLATION_STOPPED' });
}
```

- [ ] **Step 3: Build**

Run: `cd apps/extension && pnpm build`

- [ ] **Step 4: Commit**

```bash
git add apps/extension/
git commit -m "feat(extension): implement offscreen audio processing and service worker routing"
```

---

### Task 8: Extension — Content Script Subtitle Injection

**Files:**
- Modify: `apps/extension/src/content/content.ts`
- Modify: `apps/extension/src/content/content.css`

**Interfaces:**
- Consumes: Subtitle and Audio messages from Service Worker
- Produces: Subtitle UI in DOM and audio playback

- [ ] **Step 1: Implement Content Script**

```typescript
// apps/extension/src/content/content.ts
let container: HTMLElement | null = null;
let audioCtx: AudioContext | null = null;

function init() {
  if (window.location.hostname !== 'meet.google.com' || window.location.pathname.length < 2) return;

  container = document.createElement('div');
  container.id = 'lt-subtitles';
  document.body.appendChild(container);

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'MY_SUBTITLE' || msg.type === 'THEIR_SUBTITLE') {
      showSubtitle(msg.text, msg.type === 'MY_SUBTITLE' ? 'me' : 'them');
    } else if (msg.type === 'THEIR_TRANSLATED_AUDIO') {
      playAudio(msg.data);
    } else if (msg.type === 'TRANSLATION_STOPPED') {
      if (container) container.innerHTML = '';
    }
  });
}

function showSubtitle(text: string, speaker: 'me' | 'them') {
  if (!container || !text.trim()) return;
  
  let el = document.getElementById(`lt-sub-${speaker}`);
  if (!el) {
    el = document.createElement('div');
    el.id = `lt-sub-${speaker}`;
    el.className = `lt-subtitle lt-${speaker}`;
    container.appendChild(el);
  }
  
  el.textContent = `${speaker === 'me' ? '🗣️' : '👤'} ${text}`;
  
  // Auto clear after 5s
  (el as any)._timeout = clearTimeout((el as any)._timeout);
  (el as any)._timeout = setTimeout(() => { el?.remove(); }, 5000);
}

async function playAudio(base64: string) {
  if (!audioCtx) audioCtx = new AudioContext({ sampleRate: 24000 });
  
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  
  const pcm16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(pcm16.length);
  for (let i = 0; i < pcm16.length; i++) float32[i] = pcm16[i] / (pcm16[i] < 0 ? 32768 : 32767);
  
  const buf = audioCtx.createBuffer(1, float32.length, 24000);
  buf.copyToChannel(float32, 0);
  
  const src = audioCtx.createBufferSource();
  src.buffer = buf;
  src.connect(audioCtx.destination);
  src.start();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
```

- [ ] **Step 2: Add CSS**

```css
/* apps/extension/src/content/content.css */
#lt-subtitles {
  position: fixed;
  bottom: 100px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 999999;
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: none;
}

.lt-subtitle {
  padding: 8px 16px;
  border-radius: 8px;
  font-size: 18px;
  font-family: sans-serif;
  color: white;
  backdrop-filter: blur(8px);
}

.lt-me { background: rgba(79, 70, 229, 0.8); }
.lt-them { background: rgba(0, 0, 0, 0.8); }
```

- [ ] **Step 3: Build and Commit**

```bash
cd apps/extension && pnpm build
git add apps/extension/src/content/
git commit -m "feat(extension): add content script for subtitle UI and audio playback"
```

---

### Task 9: End-to-End Verification

- [ ] **Step 1: Run all tests**

```bash
pnpm test
```

- [ ] **Step 2: Build workspace**

```bash
pnpm build
```

- [ ] **Step 3: Manual Testing Checklist**
- Load `apps/extension/dist` unpacked in Chrome.
- Open popup, enter Gemini API Key, set languages.
- Open a Google Meet tab.
- Click Start Translation in popup.
- Speak and verify subtitles appear and audio is played.
- Click Stop Translation.

- [ ] **Step 4: Final commit**

```bash
git add -A
git commit -m "chore: complete Phase 1 implementation"
```
