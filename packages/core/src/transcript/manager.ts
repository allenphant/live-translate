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
