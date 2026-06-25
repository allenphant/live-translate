// apps/extension/src/background/service-worker.ts

async function ensureOffscreen() {
  const existing = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
  });
  if (existing.length > 0) return;

  await chrome.offscreen.createDocument({
    url: 'offscreen/offscreen.html',
    reasons: [chrome.offscreen.Reason.USER_MEDIA],
    justification: 'Audio capture for translation',
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'START_TRANSLATION') {
    ensureOffscreen().then(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return;

      const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
      chrome.runtime.sendMessage({ type: 'TAB_CAPTURE_STREAM_ID', streamId, target: 'offscreen' });
      chrome.runtime.sendMessage({ ...message, target: 'offscreen' });
    }).catch(err => console.error('Failed to start offscreen:', err));
  } else if (message.type === 'STOP_TRANSLATION') {
    chrome.runtime.sendMessage({ ...message, target: 'offscreen' });
  } else if (['MY_SUBTITLE', 'THEIR_SUBTITLE', 'THEIR_TRANSLATED_AUDIO', 'TRANSLATION_STARTED', 'TRANSLATION_STOPPED', 'TRANSLATION_ERROR'].includes(message.type)) {
    chrome.tabs.query({ url: 'https://meet.google.com/*' }).then((tabs) => {
      for (const tab of tabs) {
        if (tab.id) chrome.tabs.sendMessage(tab.id, message).catch((e) => console.debug('Tab message failed:', e));
      }
    });
  }
});
