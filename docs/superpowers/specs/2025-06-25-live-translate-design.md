# Live Translate — 設計文件

> **日期**: 2025-06-25
> **狀態**: Draft
> **產品**: Google Meet 即時雙向翻譯工具
> **代號**: `live-translate`

---

## 1. 概述

### 1.1 目標

打造一個即時雙向翻譯工具，讓使用者在 Google Meet 會議中可以：
- 我說中文 → 對方聽到/看到英文
- 對方說英文 → 我聽到/看到中文
- 自動產生雙語逐字稿

### 1.2 雙產品策略

| 產品 | 形式 | 目標客群 | 核心價值 |
|------|------|---------|---------|
| **Live Translate Desktop** | Electron 桌面應用 | 專業用戶、頻繁跨語言會議 | 全功能：虛擬攝影機/麥克風、字幕疊層、逐字稿 |
| **Live Translate Extension** | Chrome 瀏覽器擴充 | 輕量用戶、偶爾需要翻譯 | 快速上手：字幕注入 Meet 頁面、逐字稿面板 |

### 1.3 技術策略

- **POC 階段**：使用 Gemini Live API (`gemini-2.0-flash-live-001` 或 `gemini-3.5-live-translate-preview`) 做端到端語音翻譯
- **後續優化**：評估本地化方案（Whisper + 本地翻譯模型）以降低 token 成本
- **共用核心**：monorepo 架構，兩產品共用翻譯引擎和 UI 元件

---

## 2. 系統架構

### 2.1 Monorepo 結構

```
live-translate/
├── packages/
│   ├── core/                  # 核心翻譯引擎（共用）
│   └── ui/                    # 共用 UI 元件
├── apps/
│   ├── desktop/               # Electron 桌面應用
│   └── extension/             # Chrome Extension
├── docs/                      # 文件
├── pnpm-workspace.yaml
├── tsconfig.base.json
└── package.json
```

**Workspace 管理**: pnpm workspace

- `packages/core` → `@live-translate/core`
- `packages/ui` → `@live-translate/ui`
- `apps/desktop` → `@live-translate/desktop`
- `apps/extension` → `@live-translate/extension`

### 2.2 核心引擎架構 (`packages/core`)

```
packages/core/src/
├── gemini/
│   ├── client.ts              # Gemini Live API WebSocket 連線管理
│   ├── session.ts             # 翻譯會話（狀態機 + 重連邏輯）
│   └── types.ts               # Gemini API 型別定義
├── audio/
│   ├── processor.ts           # 音訊重取樣、分塊（16kHz mono PCM）
│   ├── buffer.ts              # 環形緩衝區（輸入/輸出音訊）
│   └── vad.ts                 # Voice Activity Detection（可選）
├── transcript/
│   ├── manager.ts             # 逐字稿管理（CRUD + 即時事件）
│   ├── formatter.ts           # 匯出格式（Markdown / SRT / TXT）
│   └── types.ts               # Utterance 型別定義
├── translation/
│   ├── engine.ts              # 翻譯引擎抽象層（策略模式）
│   ├── gemini-live.ts         # Gemini Live API 實作
│   └── local-whisper.ts       # 預留：本地 Whisper 實作
├── types.ts                   # 共用型別
└── index.ts                   # Public API
```

### 2.3 雙向翻譯資料流

這是整個系統最核心的架構決策。**需要同時運行兩個 Gemini Live API 會話**：

```
┌─────────────────────────────────────────────────────────────┐
│                    Live Translate Engine                      │
│                                                              │
│  ┌─── Session A: 我的語音 → 對方 ────────────────────────┐  │
│  │                                                        │  │
│  │  [我的麥克風] → resample 16kHz → Gemini Live API       │  │
│  │       (中文)          chunk 100ms    (zh → en)         │  │
│  │                                         │              │  │
│  │                               ┌─────────┴──────────┐   │  │
│  │                               ↓                    ↓   │  │
│  │                    [英文翻譯語音]         [英文字幕文字]  │  │
│  │                         │                    │         │  │
│  │                    虛擬麥克風輸出        虛擬攝影機疊字幕  │  │
│  │                    (對方聽到英文)       (對方看到英文字幕) │  │
│  └────────────────────────────────────────────────────────┘  │
│                                                              │
│  ┌─── Session B: 對方語音 → 我 ──────────────────────────┐  │
│  │                                                        │  │
│  │  [系統音訊/Tab音訊] → resample 16kHz → Gemini Live API │  │
│  │     (對方英文語音)         chunk 100ms    (en → zh)     │  │
│  │                                              │         │  │
│  │                                ┌─────────────┴──────┐  │  │
│  │                                ↓                    ↓  │  │
│  │                     [中文翻譯語音]         [中文字幕文字] │  │
│  │                          │                     │       │  │
│  │                     我的耳機播放          我的螢幕字幕疊層 │  │
│  │                    (我聽到中文)          (我看到中文字幕)  │  │
│  └────────────────────────────────────────────────────────┘  │
│                                                              │
│  ┌─── 逐字稿記錄 ────────────────────────────────────────┐  │
│  │  Session A 輸出 + Session B 輸出 → TranscriptManager   │  │
│  │  → 即時 UI 更新 + 會後匯出 (MD / SRT / TXT)           │  │
│  └────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
```

### 2.4 翻譯會話狀態機

```
                    ┌──────────┐
                    │   IDLE   │
                    └────┬─────┘
                         │ start()
                         ↓
                    ┌──────────┐
              ┌─────│CONNECTING│─────┐
              │     └────┬─────┘     │
              │          │ connected │ error
              │          ↓           ↓
              │     ┌──────────┐ ┌───────┐
              │     │  ACTIVE  │ │ ERROR │
              │     └────┬─────┘ └───┬───┘
              │          │           │ retry (backoff)
              │          │ pause()   └──→ CONNECTING
              │          ↓
              │     ┌──────────┐
              │     │  PAUSED  │
              │     └────┬─────┘
              │          │ resume() / stop()
              │          ↓
              └──────→ IDLE
```

每個 Session 獨立管理自己的狀態。TranslationEngine 負責協調兩個 Session 的生命週期。

---

## 3. Gemini Live API 整合

### 3.1 連線方式

使用 WebSocket 連線到 Gemini Live API：

```typescript
// 連線端點
wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent

// 初始化 setup message
{
  "setup": {
    "model": "models/gemini-2.0-flash-live-001",
    "generationConfig": {
      "responseModalities": ["AUDIO", "TEXT"],
      "speechConfig": {
        "voiceConfig": {
          "prebuiltVoiceConfig": {
            "voiceName": "Kore"  // 或其他支援語音
          }
        },
        "languageCode": "en-US"  // Session A 的目標語言
      }
    },
    "systemInstruction": {
      "parts": [{
        "text": "You are a real-time interpreter. Translate the spoken Chinese to English. Output both the translated audio and a text transcript of the translation."
      }]
    }
  }
}
```

### 3.2 音訊串流格式

| 參數 | 值 |
|------|-----|
| 取樣率 | 16,000 Hz (輸入) / 24,000 Hz (輸出) |
| 位元深度 | 16-bit signed PCM |
| 聲道 | Mono |
| 分塊大小 | 100ms = 3,200 bytes (輸入) |
| 編碼 | Base64 (WebSocket 傳輸) |

### 3.3 訊息格式

**傳送音訊（客戶端 → Gemini）**：
```json
{
  "realtimeInput": {
    "mediaChunks": [{
      "mimeType": "audio/pcm;rate=16000",
      "data": "<base64-encoded-pcm>"
    }]
  }
}
```

**接收回應（Gemini → 客戶端）**：
```json
{
  "serverContent": {
    "modelTurn": {
      "parts": [
        { "text": "Hello, how are you?" },
        {
          "inlineData": {
            "mimeType": "audio/pcm;rate=24000",
            "data": "<base64-encoded-translated-audio>"
          }
        }
      ]
    }
  }
}
```

### 3.4 重連策略

```
初始延遲: 1s
最大延遲: 30s
退避乘數: 2x
抖動: ±25%
最大重試次數: 10（之後通知使用者手動重連）
```

### 3.5 成本估算（POC 階段）

| 項目 | 估算 |
|------|------|
| Gemini Live API 定價 | 依 Google 當前定價（每百萬 token） |
| 1 小時會議 | ~2 個 session × 60 分鐘持續串流 |
| 月度成本（每天 2 小時會議） | 需根據實際 token 用量測量 |

> **Note**: POC 階段先不優化成本。後續可用 VAD（語音活動偵測）只在有人說話時傳送音訊，大幅降低 token 用量。

---

## 4. Desktop 應用設計（Electron）

### 4.1 架構

```
apps/desktop/
├── src/
│   ├── main/                      # Main Process
│   │   ├── index.ts               # 入口：app 生命週期
│   │   ├── windows.ts             # 視窗管理（主視窗 + overlay）
│   │   ├── tray.ts                # 系統匣圖示 + 選單
│   │   ├── audio/
│   │   │   ├── capture.ts         # 系統音訊捕獲
│   │   │   ├── microphone.ts      # 麥克風存取
│   │   │   └── output.ts          # 音訊輸出（耳機播翻譯）
│   │   ├── virtual/
│   │   │   ├── camera.ts          # 虛擬攝影機輸出
│   │   │   └── microphone.ts      # 虛擬麥克風輸出
│   │   ├── ipc/
│   │   │   └── handlers.ts        # IPC 通訊處理
│   │   └── store.ts               # 設定持久化（electron-store）
│   │
│   └── renderer/                  # Renderer Process (UI)
│       ├── dashboard/             # 主控面板
│       │   ├── index.html
│       │   ├── app.ts
│       │   └── styles.css
│       ├── overlay/               # 字幕疊層（透明視窗）
│       │   ├── index.html
│       │   ├── overlay.ts
│       │   └── styles.css
│       └── transcript/            # 逐字稿檢視
│           ├── index.html
│           ├── viewer.ts
│           └── styles.css
│
├── native/                        # Native Addons（C++/Rust）
│   ├── virtual-camera/
│   │   ├── windows/               # DirectShow
│   │   ├── macos/                 # CoreMediaIO
│   │   └── linux/                 # v4l2loopback
│   └── virtual-mic/
│       ├── windows/               # WASAPI virtual device
│       ├── macos/                 # CoreAudio HAL
│       └── linux/                 # PipeWire/PulseAudio
│
├── resources/                     # 靜態資源（圖示、字型）
├── package.json
└── electron-builder.yml           # 打包設定
```

### 4.2 音訊捕獲策略

#### 我的麥克風（Session A 輸入）
```typescript
// 使用 Electron 的 navigator.mediaDevices
const stream = await navigator.mediaDevices.getUserMedia({
  audio: {
    sampleRate: 16000,
    channelCount: 1,
    echoCancellation: true,
    noiseSuppression: true
  }
});
```

#### 對方語音 — 系統音訊捕獲（Session B 輸入）

這是 Desktop 版的核心挑戰。需要捕獲「Google Meet 播放的對方語音」而不包含「我自己的聲音」。

| 平台 | 方案 | 說明 |
|------|------|------|
| **Windows** | WASAPI Loopback Capture | 捕獲特定應用（Chrome）的音訊輸出，原生支援 |
| **macOS** | BlackHole / ScreenCaptureKit | 需安裝虛擬音訊驅動，或用 macOS 12.3+ 的 ScreenCaptureKit |
| **Linux** | PipeWire / PulseAudio monitor | 監聽特定 sink 的音訊輸出 |

**POC 階段簡化方案**：使用 Electron 的 `desktopCapturer` API 搭配 `audio: true` 捕獲系統音訊。雖然會混入自己的聲音，但搭配 echo cancellation 可以先用。

### 4.3 字幕疊層視窗

```typescript
// 建立透明、always-on-top、click-through 的字幕視窗
const overlay = new BrowserWindow({
  transparent: true,
  frame: false,
  alwaysOnTop: true,
  skipTaskbar: true,
  focusable: false,        // 不會搶焦點
  hasShadow: false,
  webPreferences: {
    preload: path.join(__dirname, 'preload.js')
  }
});

// 設定為 click-through（滑鼠事件穿透）
overlay.setIgnoreMouseEvents(true, { forward: true });
```

字幕 UI 特性：
- 半透明黑色背景 + 白色文字
- 最新的翻譯在最下方
- 顯示最近 3 句翻譯，舊的自動淡出
- 可拖曳調整位置（透過主控面板設定）
- 字體大小可調

### 4.4 虛擬攝影機（進階功能）

**原理**：捕獲使用者的真實攝影機畫面 → 在畫面底部疊加翻譯字幕 → 輸出到虛擬攝影機裝置 → Google Meet 選擇虛擬攝影機。

**MVP 簡化方案**：先不實作 native virtual camera，改用 OBS 的虛擬攝影機搭配 NDI 或 window capture。使用者需安裝 OBS，但我們的 app 提供字幕視窗供 OBS 捕獲。

**完整方案**（後續版本）：
- Windows: 註冊 DirectShow Virtual Camera filter
- macOS: CoreMediaIO DAL Plugin
- Linux: v4l2loopback kernel module + 寫入 `/dev/video*`

### 4.5 虛擬麥克風（進階功能）

**原理**：Gemini 回傳的翻譯語音 → 寫入虛擬音訊裝置 → Google Meet 選擇虛擬麥克風。

**MVP 簡化方案**：使用現有的虛擬音訊驅動：
- Windows: VB-Cable（免費）/ VoiceMeeter
- macOS: BlackHole（開源免費）
- Linux: PipeWire virtual source（內建）

我們的 app 透過 Web Audio API 或 native addon 將翻譯音訊輸出到這些虛擬裝置。

---

## 5. Chrome Extension 設計

### 5.1 架構

```
apps/extension/
├── src/
│   ├── background/
│   │   └── service-worker.ts      # Gemini API 連線、生命週期
│   ├── content/
│   │   ├── meet-detector.ts       # 偵測是否在 Google Meet 頁面
│   │   ├── audio-capture.ts       # 攔截 Meet 的音訊串流
│   │   ├── subtitle-injector.ts   # 在 Meet UI 注入字幕 DOM
│   │   └── styles.css             # 字幕樣式
│   ├── sidepanel/
│   │   ├── index.html             # Side Panel 入口
│   │   ├── panel.ts               # 逐字稿 + 控制面板
│   │   └── styles.css
│   ├── popup/
│   │   ├── index.html             # Popup 快速設定
│   │   ├── popup.ts
│   │   └── styles.css
│   └── shared/
│       └── storage.ts             # Chrome Storage 封裝
│
├── manifest.json                  # Manifest V3
├── package.json
└── icons/
```

### 5.2 Manifest V3 權限

```json
{
  "manifest_version": 3,
  "name": "Live Translate for Google Meet",
  "version": "0.1.0",
  "permissions": [
    "activeTab",
    "tabCapture",
    "storage",
    "sidePanel",
    "offscreen"
  ],
  "host_permissions": [
    "https://meet.google.com/*"
  ],
  "content_scripts": [{
    "matches": ["https://meet.google.com/*"],
    "js": ["content/meet-detector.js", "content/subtitle-injector.js"],
    "css": ["content/styles.css"]
  }],
  "side_panel": {
    "default_path": "sidepanel/index.html"
  },
  "background": {
    "service_worker": "background/service-worker.js",
    "type": "module"
  },
  "action": {
    "default_popup": "popup/index.html",
    "default_icon": "icons/icon-128.png"
  }
}
```

### 5.3 音訊捕獲策略

#### 我的麥克風（Session A 輸入）
```typescript
// Content Script 中透過 getUserMedia 取得
const micStream = await navigator.mediaDevices.getUserMedia({
  audio: { echoCancellation: true, noiseSuppression: true }
});
```

#### 對方語音（Session B 輸入）
Chrome Extension 有兩種方式擷取 Tab 音訊：

**方式 1: `chrome.tabCapture`**（推薦）
```typescript
// 在 Service Worker 中
chrome.tabCapture.capture(
  { audio: true, video: false },
  (stream) => {
    // stream 包含該 tab 的所有音訊輸出（= 對方的語音）
  }
);
```

**方式 2: Offscreen Document + `getDisplayMedia`**
```typescript
// 需要 offscreen document 來處理音訊
chrome.offscreen.createDocument({
  url: 'offscreen.html',
  reasons: ['USER_MEDIA'],
  justification: 'Audio processing for translation'
});
```

> **選擇 `tabCapture`**：更直接，不需要使用者額外同意螢幕分享。

### 5.4 字幕注入

將翻譯字幕直接注入 Google Meet 的 DOM：

```typescript
// 在 Meet 頁面底部創建字幕容器
function createSubtitleOverlay(): HTMLElement {
  const container = document.createElement('div');
  container.id = 'live-translate-subtitles';
  container.style.cssText = `
    position: fixed;
    bottom: 80px;           /* 避開 Meet 的控制列 */
    left: 50%;
    transform: translateX(-50%);
    max-width: 80%;
    z-index: 99999;
    pointer-events: none;
  `;
  document.body.appendChild(container);
  return container;
}
```

### 5.5 功能限制（相比 Desktop）

| 功能 | Extension | 原因 |
|------|-----------|------|
| 虛擬攝影機 | ❌ | 瀏覽器沙箱無法建立系統級裝置 |
| 虛擬麥克風 | ❌ | 同上 |
| 系統音訊捕獲 | ⚠️ 只能捕獲 Tab 音訊 | `tabCapture` API 限制 |
| 字幕疊層 | ✅ 注入 DOM | 只在 Meet 頁面內 |
| 逐字稿 | ✅ Side Panel | 存到 Chrome Storage |
| TTS 語音輸出 | ✅ Web Audio API | 在 Tab 內播放 |

---

## 6. 共用 UI 元件 (`packages/ui`)

### 6.1 字幕渲染器

```typescript
interface SubtitleEntry {
  id: string;
  speaker: 'me' | 'them';
  originalText: string;
  translatedText: string;
  timestamp: number;
  isFinal: boolean;      // 是否已完成（vs. 正在辨識中）
}

interface SubtitleRendererOptions {
  maxVisible: number;     // 最多顯示幾句（預設 3）
  fadeOutMs: number;      // 淡出時間（預設 5000ms）
  fontSize: number;       // 字體大小
  position: 'top' | 'bottom';
  showOriginal: boolean;  // 是否同時顯示原文
  theme: 'dark' | 'light' | 'transparent';
}
```

### 6.2 設定面板

共用設定項目：
- API Key 輸入
- 來源語言 / 目標語言選擇
- 字幕顯示偏好（位置、大小、主題）
- 逐字稿設定（自動儲存、匯出格式）
- 音訊裝置選擇（麥克風、揚聲器）

---

## 7. 逐字稿系統

### 7.1 資料模型

```typescript
interface Utterance {
  id: string;
  sessionId: string;           // 屬於哪個翻譯 session
  speaker: 'me' | 'them';
  originalLang: string;        // 'zh-TW' | 'en-US'
  originalText: string;
  translatedText: string;
  startTime: number;           // 相對會議開始的 ms
  endTime: number;
  confidence: number;          // 0-1 辨識信心度
  isFinal: boolean;
}

interface MeetingTranscript {
  id: string;
  meetingTitle?: string;
  startedAt: Date;
  endedAt?: Date;
  participants: string[];
  utterances: Utterance[];
  settings: {
    sourceLang: string;
    targetLang: string;
    engine: string;
  };
}
```

### 7.2 匯出格式

**Markdown**:
```markdown
# 會議逐字稿 - 2025-06-25 14:00

## 參與者
- 我（中文）
- John（英文）

## 對話記錄

**[00:01:23] 我**: 我們來討論一下這個專案的進度
> *Translation*: Let's discuss the progress of this project

**[00:01:35] John**: Sure, I have some updates on the backend
> *翻譯*: 當然，我有一些後端的更新
```

**SRT** (字幕檔):
```srt
1
00:01:23,000 --> 00:01:28,000
Let's discuss the progress of this project

2
00:01:35,000 --> 00:01:40,000
當然，我有一些後端的更新
```

---

## 8. MVP 開發階段

### Phase 1: Core Engine + Extension（2-3 週）

> 目標：在 Chrome Extension 中實現基本的單向翻譯字幕

1. `packages/core`: Gemini Live API 客戶端 + 音訊處理
2. `apps/extension`: 基本 Manifest V3 骨架
3. 單向翻譯：對方英文 → 我的中文字幕
4. Content Script 字幕注入 Meet 頁面
5. 基本的 Popup 設定（API Key、語言選擇）

### Phase 2: 雙向翻譯 + 逐字稿（1-2 週）

> 目標：完成雙向翻譯和逐字稿功能

1. 新增 Session A（我的麥克風 → 翻譯）
2. Side Panel 逐字稿即時顯示
3. 逐字稿儲存到 Chrome Storage
4. 逐字稿匯出（MD / SRT）

### Phase 3: Desktop 基礎版（2-3 週）

> 目標：Electron 應用的基本框架 + 字幕疊層

1. Electron 主框架 + 視窗管理
2. 麥克風 + 系統音訊捕獲
3. 透明字幕疊層視窗
4. 共用 core engine 的驗證
5. 逐字稿存檔到本地

### Phase 4: Desktop 進階功能（3-4 週）

> 目標：虛擬裝置 + 完整 UX

1. 虛擬攝影機輸出（字幕嵌入畫面）
2. 虛擬麥克風輸出（翻譯語音）
3. 系統匣 + 全域快捷鍵
4. 設定持久化 + UI 美化
5. 各平台打包測試

### Phase 5: 優化與本地化（持續）

1. VAD 優化（只在說話時傳送音訊，降低 token 成本）
2. 評估 Whisper + 本地翻譯模型
3. 效能調校（延遲優化）
4. 多語言支援擴展

---

## 9. 技術決策記錄

### 9.1 為什麼不需要 OBS？

| OBS 在參考專案中的角色 | 我們的替代方案 |
|----------------------|--------------|
| Browser Source 顯示字幕 | Electron: 透明 overlay 視窗 / Extension: DOM 注入 |
| 虛擬攝影機輸出 | Electron: native addon 直接建立虛擬攝影機 |
| 音訊混音 | Electron: Web Audio API + 虛擬音訊裝置 |
| 場景管理 | 不需要（我們不是直播工具） |

**結論**：OBS 對我們的場景是多餘的中間層。直接實作更輕量、更好整合。

### 9.2 為什麼用兩個 Gemini Session？

一個 Gemini Live API session 只能設定一個翻譯方向（source → target）。雙向翻譯需要：
- Session A: zh → en（我的聲音翻成英文）
- Session B: en → zh（對方的聲音翻成中文）

這也有一個好處：兩個 session 的音訊輸入/輸出完全獨立，不會互相干擾。

### 9.3 為什麼選 pnpm workspace？

- npm workspace: 功能較弱，hoisting 問題多
- yarn workspace: 可行，但 pnpm 更快且磁碟效率更高
- nx/turborepo: 對這個規模的專案太重了
- **pnpm workspace**: 夠用、快速、簡單

---

## 10. 風險與緩解

| 風險 | 影響 | 緩解措施 |
|------|------|---------|
| Gemini Live API token 成本高 | 長時間會議費用高 | Phase 5 引入本地 Whisper；VAD 減少靜默傳送 |
| 系統音訊捕獲跨平台困難 | Desktop 版開發週期長 | MVP 先用 desktopCapturer，進階版再做 per-app capture |
| Chrome Extension tabCapture 限制 | 可能無法完美分離音訊 | 搭配 echo cancellation 處理 |
| Google Meet DOM 結構變動 | Extension 字幕注入可能壞掉 | 使用穩定的 CSS selector，加 MutationObserver 監聽 |
| 虛擬攝影機/麥克風的 native addon | 每平台要分別維護 | 先用現有開源驅動（OBS Virtual Cam、BlackHole），後續再自建 |
| Gemini API 延遲 | 字幕/語音不夠即時 | 使用串流模式、接收部分結果就先顯示 |

---

## 附錄 A: 參考專案分析

| 專案 | 技術棧 | 我們可借鑑的 |
|------|--------|-------------|
| [eddieoz/OBS-live-translation](https://github.com/eddieoz/OBS-live-translation) | webkitSpeechRecognition + Google Apps Script + OBS | 字幕 HTML 渲染方式 |
| [weisunglee/obs-live-translate](https://github.com/weisunglee/obs-live-translate) | Gemini Live API + OBS C++ Plugin | Gemini Live API 的 WebSocket 用法、音訊串流 chunking 策略、重連邏輯 |
| [royshil/obs-localvocal](https://github.com/royshil/obs-localvocal) | Whisper.cpp + CTranslate2 | 後續本地化的參考：本地 STT + NMT 模型整合 |
