import './content.css';

let container: HTMLElement | null = null;
let audioCtx: AudioContext | null = null;
const timeouts = new Map<HTMLElement, ReturnType<typeof setTimeout>>();

function init() {
  if (window.location.hostname !== 'meet.google.com' || window.location.pathname.length < 2) return;

  container = document.createElement('div');
  container.id = 'lt-subtitles';
  document.body.appendChild(container);

  chrome.runtime.onMessage.addListener((msg: any) => {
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
  if (timeouts.has(el)) {
    clearTimeout(timeouts.get(el));
  }
  timeouts.set(el, setTimeout(() => {
    el?.remove();
    timeouts.delete(el!);
  }, 5000));
}

function playAudio(base64: string) {
  if (!audioCtx) audioCtx = new AudioContext({ sampleRate: 24000 });
  
  const binary = atob(base64);
  if (binary.length === 0) return;

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  
  const pcm16 = new Int16Array(bytes.buffer, 0, Math.floor(bytes.length / 2));
  const float32 = new Float32Array(pcm16.length);
  if (float32.length === 0) return;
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
