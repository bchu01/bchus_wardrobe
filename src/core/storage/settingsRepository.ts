import type { WardrobeDatabase } from './database';

/** Setting name of the user's own Anthropic API key (bring-your-own-key for the optional AI album analysis). */
export const ANTHROPIC_API_KEY_SETTING = 'anthropicApiKey';

/** Which AI the album analysis uses: 'anthropic' (default) or 'local'. */
export const ANALYSIS_PROVIDER_SETTING = 'analysisProvider';
/** JSON `{url, model}` of the user's local AI (Ollama on their own computer). */
export const LOCAL_AI_SETTING = 'localAi';

export type AnalysisProviderKind = 'anthropic' | 'local';

export interface LocalAiSettings {
  url: string;
  model: string;
}

const MIN_KEY_LENGTH = 20;
const MAX_KEY_LENGTH = 400;

export class InvalidApiKeyError extends Error {
  constructor() {
    super('That doesn’t look like an API key. Copy the whole key from console.anthropic.com and paste it again.');
    this.name = 'InvalidApiKeyError';
  }
}

/**
 * Storage boundary for device-only settings. Values stay in this device's IndexedDB: they are never included in
 * backups, never restored over, and must never be logged.
 */
export interface SettingsRepository {
  getAnthropicApiKey(): Promise<string | null>;
  /** Trims and stores the key. Rejects with InvalidApiKeyError when it can't be a key. */
  saveAnthropicApiKey(key: string): Promise<void>;
  removeAnthropicApiKey(): Promise<void>;
  getAnalysisProvider(): Promise<AnalysisProviderKind>;
  saveAnalysisProvider(kind: AnalysisProviderKind): Promise<void>;
  getLocalAi(): Promise<LocalAiSettings | null>;
  /** Stores already-cleaned values (see cleanLocalAiUrl / cleanLocalModel). */
  saveLocalAi(settings: LocalAiSettings): Promise<void>;
  removeLocalAi(): Promise<void>;
}

function parseLocalAi(value: string): LocalAiSettings | null {
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      parsed &&
      typeof parsed === 'object' &&
      'url' in parsed &&
      typeof parsed.url === 'string' &&
      'model' in parsed &&
      typeof parsed.model === 'string'
    ) {
      return { url: parsed.url, model: parsed.model };
    }
  } catch (cause) {
    console.error('The stored local AI setting is damaged', cause);
  }
  return null;
}

/** Trimmed key, or throws InvalidApiKeyError. Keys are opaque; only basic shape is checked. */
export function cleanApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length < MIN_KEY_LENGTH || trimmed.length > MAX_KEY_LENGTH || /\s/.test(trimmed)) {
    throw new InvalidApiKeyError();
  }
  return trimmed;
}

/** "…AbCd": what the UI shows instead of the key. */
export function apiKeyHint(key: string): string {
  return `…${key.slice(-4)}`;
}

export class DexieSettingsRepository implements SettingsRepository {
  private readonly db: WardrobeDatabase;
  private readonly now: () => Date;

  constructor(db: WardrobeDatabase, now: () => Date = () => new Date()) {
    this.db = db;
    this.now = now;
  }

  async getAnthropicApiKey(): Promise<string | null> {
    const row = await this.db.settings.get(ANTHROPIC_API_KEY_SETTING);
    return row ? row.value : null;
  }

  async saveAnthropicApiKey(key: string): Promise<void> {
    const value = cleanApiKey(key);
    await this.db.settings.put({ name: ANTHROPIC_API_KEY_SETTING, value, updatedAt: this.now().toISOString() });
  }

  async removeAnthropicApiKey(): Promise<void> {
    await this.db.settings.delete(ANTHROPIC_API_KEY_SETTING);
  }

  async getAnalysisProvider(): Promise<AnalysisProviderKind> {
    const row = await this.db.settings.get(ANALYSIS_PROVIDER_SETTING);
    return row?.value === 'local' ? 'local' : 'anthropic';
  }

  async saveAnalysisProvider(kind: AnalysisProviderKind): Promise<void> {
    await this.db.settings.put({ name: ANALYSIS_PROVIDER_SETTING, value: kind, updatedAt: this.now().toISOString() });
  }

  async getLocalAi(): Promise<LocalAiSettings | null> {
    const row = await this.db.settings.get(LOCAL_AI_SETTING);
    return row ? parseLocalAi(row.value) : null;
  }

  async saveLocalAi(settings: LocalAiSettings): Promise<void> {
    await this.db.settings.put({
      name: LOCAL_AI_SETTING,
      value: JSON.stringify({ url: settings.url, model: settings.model }),
      updatedAt: this.now().toISOString(),
    });
  }

  async removeLocalAi(): Promise<void> {
    await this.db.settings.delete(LOCAL_AI_SETTING);
  }
}
