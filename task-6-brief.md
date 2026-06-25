### Task 6: Extension — Manifest, Build Config, and Popup

**Files:**
- Create: `apps/extension/manifest.json`
- Create: `apps/extension/vite.config.ts`
- Create: `apps/extension/src/popup/index.html`
- Create: `apps/extension/src/popup/popup.ts`
- Create: `apps/extension/src/popup/popup.css`
- Create: `apps/extension/src/shared/storage.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - Working extension structure with popup
  - `StorageManager` with `get/set`

- [ ] **Step 1: Create manifest.json**

```json
// apps/extension/manifest.json
{
  "manifest_version": 3,
  "name": "Live Translate for Google Meet",
  "version": "0.1.0",
  "description": "Real-time bidirectional translation for Google Meet",
  "permissions": [
    "activeTab",
    "tabCapture",
    "offscreen",
    "storage",
    "sidePanel"
  ],
  "host_permissions": [
    "https://meet.google.com/*"
  ],
  "action": {
    "default_popup": "popup/index.html"
  },
  "background": {
    "service_worker": "background/service-worker.js",
    "type": "module"
  },
  "content_scripts": [
    {
      "matches": ["https://meet.google.com/*"],
      "js": ["content/content.js"],
      "css": ["content/content.css"],
      "run_at": "document_idle"
    }
  ],
  "side_panel": {
    "default_path": "sidepanel/index.html"
  }
}
```

- [ ] **Step 2: Create Vite build config**

```typescript
// apps/extension/vite.config.ts
import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: resolve(__dirname, 'src/popup/index.html'),
        'background/service-worker': resolve(__dirname, 'src/background/service-worker.ts'),
        'content/content': resolve(__dirname, 'src/content/content.ts'),
        'offscreen/offscreen': resolve(__dirname, 'src/offscreen/offscreen.html'),
        sidepanel: resolve(__dirname, 'src/sidepanel/index.html'),
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: '[name].[ext]',
      },
    },
    target: 'esnext',
    minify: false,
  }
});
```

- [ ] **Step 3: Create StorageManager**

```typescript
// apps/extension/src/shared/storage.ts

export interface AppSettings {
  apiKey: string;
  myLanguage: string;
  theirLanguage: string;
}

const DEFAULTS: AppSettings = {
  apiKey: '',
  myLanguage: 'zh-TW',
  theirLanguage: 'en-US',
};

export async function getSettings(): Promise<AppSettings> {
  const stored = await chrome.storage.local.get(DEFAULTS);
  return stored as AppSettings;
}

export async function saveSettings(settings: Partial<AppSettings>): Promise<void> {
  await chrome.storage.local.set(settings);
}
```

- [ ] **Step 4: Create popup files**

```html
<!-- apps/extension/src/popup/index.html -->
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <link rel="stylesheet" href="popup.css">
</head>
<body>
  <div class="container">
    <h2>Live Translate</h2>
    <input type="password" id="apiKey" placeholder="Gemini API Key" />
    
    <label>My Language:</label>
    <select id="myLang"><option value="zh-TW">zh-TW</option><option value="en-US">en-US</option></select>
    
    <label>Their Language:</label>
    <select id="theirLang"><option value="en-US">en-US</option><option value="zh-TW">zh-TW</option></select>

    <div id="status">Ready</div>

    <button id="saveBtn">Save Settings</button>
    <button id="startBtn">Start Translation</button>
    <button id="stopBtn" style="display: none;">Stop Translation</button>
  </div>
  <script type="module" src="popup.ts"></script>
</body>
</html>
```

```css
/* apps/extension/src/popup/popup.css */
body { width: 300px; font-family: sans-serif; padding: 10px; background: #222; color: #fff; }
input, select, button { width: 100%; margin-bottom: 10px; padding: 8px; }
#status { margin-bottom: 10px; color: #aaa; }
```

```typescript
// apps/extension/src/popup/popup.ts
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
```

- [ ] **Step 5: Create stubs for other entry points**

```typescript
// apps/extension/src/background/service-worker.ts
chrome.runtime.onInstalled.addListener(() => console.log('Installed'));
```
```typescript
// apps/extension/src/content/content.ts
console.log('Content script loaded');
```
```css
/* apps/extension/src/content/content.css */
```
```html
<!-- apps/extension/src/offscreen/offscreen.html -->
<script type="module" src="offscreen.ts"></script>
```
```typescript
// apps/extension/src/offscreen/offscreen.ts
console.log('Offscreen loaded');
```
```html
<!-- apps/extension/src/sidepanel/index.html -->
<body>Sidepanel</body>
```

- [ ] **Step 6: Copy manifest during build**

Add a script in `apps/extension/package.json`:
Update `"build"` script to: `"build": "vite build && cp manifest.json dist/"`

- [ ] **Step 7: Build**

Run: `cd apps/extension && pnpm build`
Expected: Build succeeds

- [ ] **Step 8: Commit**

```bash
git add apps/extension/
git commit -m "feat(extension): scaffold Chrome Extension with popup and Vite build"
```

---

