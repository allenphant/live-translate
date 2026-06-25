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
