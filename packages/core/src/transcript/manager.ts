import type { Utterance } from './types.js';

type TranscriptEvent = 'utterance' | 'update' | 'clear';
type TranscriptHandler<T = unknown> = (data: T) => void;

export class TranscriptManager {
  private nextId = 1;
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
      id: `u_${this.nextId++}`,
    };
    this.utterances.push(utterance);
    this.emit('utterance', utterance);
    return utterance;
  }

  updateUtterance(id: string, updates: Partial<Utterance>): void {
    const idx = this.utterances.findIndex((u) => u.id === id);
    if (idx === -1) {
      throw new Error('Utterance not found');
    }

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
