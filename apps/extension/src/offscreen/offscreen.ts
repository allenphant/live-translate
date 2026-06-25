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
  if (engine) stopTranslation();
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
      const binary = Array.from(bytes).map(b => String.fromCharCode(b)).join('');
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
