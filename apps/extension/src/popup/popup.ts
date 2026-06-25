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
