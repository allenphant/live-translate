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

