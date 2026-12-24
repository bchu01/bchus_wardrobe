import { describe, expect, it } from 'vitest';
import {
  checkLocalAi,
  cleanLocalAiUrl,
  createOllamaStyleAnalysisClient,
  InvalidLocalAiUrlError,
  LOCAL_MAX_REPLY_TOKENS,
  LOCAL_PHOTOS_PER_REQUEST,
  LOCAL_REPLY_SCHEMA,
  readOllamaReply,
} from '../src/core/styleAnalysis/ollamaClient';
import { chunkEvenly } from '../src/core/styleAnalysis/run';
import { STYLE_ANALYSIS_REPLY_SCHEMA } from '../src/core/styleAnalysis/prompt';
import { AI_ANALYSIS_LIMITS } from '../src/core/models/styleProfile';
import { StyleAnalysisError } from '../src/core/styleAnalysis/types';
import { ANALYSIS_PROVIDER_SETTING, DexieSettingsRepository } from '../src/core/storage/settingsRepository';
import { WardrobeDatabase } from '../src/core/storage/database';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const request = {
  system: 'SYSTEM',
  text: 'TEXT',
  images: [{ mediaType: 'image/jpeg' as const, data: 'AAAA' }],
};

async function kindOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof StyleAnalysisError) return error.kind;
    throw error;
  }
  return 'resolved';
}

describe('cleanLocalAiUrl', () => {
  it('keeps only the https origin and adds https:// when missing', () => {
    expect(cleanLocalAiUrl(' https://my-mac.tail1234.ts.net/api/ ')).toBe('https://my-mac.tail1234.ts.net');
    expect(cleanLocalAiUrl('my-mac.tail1234.ts.net')).toBe('https://my-mac.tail1234.ts.net');
  });

  it('allows plain http only for loopback', () => {
    expect(cleanLocalAiUrl('http://localhost:11434')).toBe('http://localhost:11434');
    expect(() => cleanLocalAiUrl('http://192.168.1.20:11434')).toThrow(InvalidLocalAiUrlError);
  });

  it('rejects junk, other schemes and credentials', () => {
    for (const bad of ['', 'not a url at all', 'ftp://mac', 'https://user:pw@mac.ts.net']) {
      expect(() => cleanLocalAiUrl(bad)).toThrow(InvalidLocalAiUrlError);
    }
  });
});

describe('Ollama client', () => {
  it('sends the photos, schema and prompt to /api/chat and parses the JSON reply', async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const client = createOllamaStyleAnalysisClient({ url: 'https://mac.ts.net/', model: 'qwen2.5vl:7b' }, (url, init) => {
      calls.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return Promise.resolve(json({ message: { content: '{"summary":"ok"}' }, done_reason: 'stop' }));
    });
    expect(client.model).toBe('local:qwen2.5vl:7b');
    expect(client.maxPhotosPerRequest).toBe(LOCAL_PHOTOS_PER_REQUEST);
    await expect(client.analyze(request)).resolves.toEqual({ summary: 'ok' });
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call?.url).toBe('https://mac.ts.net/api/chat');
    expect(call?.body.model).toBe('qwen2.5vl:7b');
    expect(call?.body.stream).toBe(false);
    // A bounded schema plus a token cap: small local models can otherwise repeat list items until the context fills.
    expect(call?.body.format).toEqual(LOCAL_REPLY_SCHEMA);
    expect(call?.body.options).toMatchObject({ num_predict: LOCAL_MAX_REPLY_TOKENS });
    expect(call?.body.messages).toEqual([
      { role: 'system', content: 'SYSTEM' },
      { role: 'user', content: 'TEXT', images: ['AAAA'] },
    ]);
  });

  it('bounds every list and text in the local reply schema to the analysis limits', () => {
    expect(Object.keys(LOCAL_REPLY_SCHEMA.properties)).toEqual(Object.keys(STYLE_ANALYSIS_REPLY_SCHEMA.properties));
    const p = LOCAL_REPLY_SCHEMA.properties;
    expect(p.summary.maxLength).toBe(AI_ANALYSIS_LIMITS.summary);
    expect(p.keywords.maxItems).toBe(AI_ANALYSIS_LIMITS.keywords);
    expect(p.formulas.maxItems).toBe(AI_ANALYSIS_LIMITS.formulas);
    expect(p.formulas.items.properties.description.maxLength).toBe(AI_ANALYSIS_LIMITS.formulaDescription);
    expect(p.shoppingList.maxItems).toBe(AI_ANALYSIS_LIMITS.shoppingList);
    expect(p.shoppingList.items.properties.reason.maxLength).toBe(AI_ANALYSIS_LIMITS.suggestionReason);
  });

  it('maps failures to friendly errors', async () => {
    const make = (respond: () => Promise<Response>) =>
      createOllamaStyleAnalysisClient({ url: 'https://mac.ts.net', model: 'm' }, respond).analyze(request);
    expect(await kindOf(make(() => Promise.reject(new TypeError('Failed to fetch'))))).toBe('local-unreachable');
    expect(await kindOf(make(() => Promise.resolve(json({ error: 'model "m" not found, try pulling it first' }, 404))))).toBe(
      'local-model',
    );
    expect(await kindOf(make(() => Promise.resolve(json({ error: 'this model does not support images' }, 500))))).toBe(
      'local-no-vision',
    );
    expect(
      await kindOf(
        make(() => Promise.resolve(json({ error: 'Multimodal data provided, but model does not support multimodal requests.' }, 400))),
      ),
    ).toBe('local-no-vision');
    expect(await kindOf(make(() => Promise.resolve(new Response('', { status: 403 }))))).toBe('local-forbidden');
    expect(await kindOf(make(() => Promise.resolve(json({ error: 'boom' }, 500))))).toBe('local-failed');
  });

  it('rejects truncated and non-JSON replies', () => {
    expect(() => readOllamaReply({ message: { content: '{"a":' }, done_reason: 'length' })).toThrow(StyleAnalysisError);
    expect(() => readOllamaReply({ message: { content: 'not json' } })).toThrow(StyleAnalysisError);
    expect(() => readOllamaReply(null)).toThrow(StyleAnalysisError);
  });

  it('splits a 40-photo album into small local requests', () => {
    expect(chunkEvenly(Array.from({ length: 40 }, (_, i) => i), LOCAL_PHOTOS_PER_REQUEST)).toHaveLength(10);
  });
});

describe('checkLocalAi', () => {
  it('lists models and says whether the chosen one is installed', async () => {
    const tags = () => Promise.resolve(json({ models: [{ name: 'qwen2.5vl:7b' }, { name: 'llava:latest' }] }));
    await expect(checkLocalAi({ url: 'https://mac.ts.net', model: 'qwen2.5vl:7b' }, tags)).resolves.toEqual({
      ok: true,
      models: ['qwen2.5vl:7b', 'llava:latest'],
      hasModel: true,
    });
    await expect(checkLocalAi({ url: 'https://mac.ts.net', model: 'llava' }, tags)).resolves.toMatchObject({ hasModel: true });
    await expect(checkLocalAi({ url: 'https://mac.ts.net', model: 'gemma3:4b' }, tags)).resolves.toMatchObject({
      hasModel: false,
    });
  });

  it('reports an unreachable computer', async () => {
    const result = await checkLocalAi({ url: 'https://mac.ts.net', model: 'm' }, () => Promise.reject(new TypeError('x')));
    expect(result.ok).toBe(false);
  });
});

describe('local AI settings', () => {
  it('stores the provider choice and the computer address on the device', async () => {
    const db = new WardrobeDatabase(`settings-local-${Math.random()}`);
    const settings = new DexieSettingsRepository(db);
    await expect(settings.getAnalysisProvider()).resolves.toBe('anthropic');
    await settings.saveAnalysisProvider('local');
    await settings.saveLocalAi({ url: 'https://mac.ts.net', model: 'qwen2.5vl:7b' });
    await expect(settings.getAnalysisProvider()).resolves.toBe('local');
    await expect(settings.getLocalAi()).resolves.toEqual({ url: 'https://mac.ts.net', model: 'qwen2.5vl:7b' });
    await db.settings.put({ name: ANALYSIS_PROVIDER_SETTING, value: 'something-else', updatedAt: 'x' });
    await expect(settings.getAnalysisProvider()).resolves.toBe('anthropic');
    await settings.removeLocalAi();
    await expect(settings.getLocalAi()).resolves.toBeNull();
    db.close();
  });
});
