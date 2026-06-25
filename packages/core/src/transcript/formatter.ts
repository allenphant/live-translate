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
