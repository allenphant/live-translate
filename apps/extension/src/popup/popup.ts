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
    try {
      await saveSettings({
        apiKey: apiKey.value,
        myLanguage: myLang.value,
        theirLanguage: theirLang.value,
      });
      status.innerText = 'Saved!';
    } catch (e: any) {
      status.innerText = 'Error saving settings: ' + e.message;
    }
  });

  startBtn.addEventListener('click', async () => {
    try {
      await chrome.runtime.sendMessage({ type: 'START_TRANSLATION' });
    } catch (e: any) {
      status.innerText = 'Error: ' + e.message;
    }
  });

  stopBtn.addEventListener('click', async () => {
    try {
      await chrome.runtime.sendMessage({ type: 'STOP_TRANSLATION' });
    } catch (e: any) {
      status.innerText = 'Error: ' + e.message;
    }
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
