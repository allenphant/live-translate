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
