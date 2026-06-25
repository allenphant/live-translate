import { describe, it, expect, vi } from 'vitest';
import { TranscriptManager } from './manager.js';
import { formatMarkdown, formatSRT } from './formatter.js';

describe('TranscriptManager', () => {
  it('uses isolated id counters for different instances', () => {
    const tm1 = new TranscriptManager();
    const tm2 = new TranscriptManager();
    const u1 = tm1.addUtterance({
      speaker: 'me', originalLang: 'en-US', originalText: 'Hi', translatedText: '嗨',
      startTime: 0, endTime: 1000, isFinal: true,
    });
    const u2 = tm2.addUtterance({
      speaker: 'me', originalLang: 'en-US', originalText: 'Hi', translatedText: '嗨',
      startTime: 0, endTime: 1000, isFinal: true,
    });
    expect(u1.id).toBe('u_1');
    expect(u2.id).toBe('u_1');
  });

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

  it('throws an error when updating a non-existent utterance', () => {
    const tm = new TranscriptManager();
    expect(() => {
      tm.updateUtterance('invalid-id', { translatedText: 'fail' });
    }).toThrow('Utterance not found');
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
