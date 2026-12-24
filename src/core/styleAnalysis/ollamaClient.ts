/**
 * Local-AI implementation of StyleAnalysisClient: a vision model run by Ollama on the user's own computer
 * (e.g. their Mac), reached from the phone over a private HTTPS address such as a Tailscale `*.ts.net` name.
 * Free to use and nothing leaves the user's own devices. The computer must be on and running Ollama.
 *
 * Uses Ollama's native chat API with `format` set to the reply JSON schema, so the model's output is constrained
 * to the same shape the Claude client returns; replies are validated by normalizeChunkReply like any other.
 */
import { AI_ANALYSIS_LIMITS as L } from '../models/styleProfile';
import { StyleAnalysisError, type StyleAnalysisClient, type StyleAnalysisRequest } from './types';

/** Suggested vision model (about 6 GB). Any Ollama vision model works. */
export const DEFAULT_LOCAL_MODEL = 'qwen2.5vl:7b';
/** Local models get fewer photos per request: their context window is smaller and inference is slower. */
export const LOCAL_PHOTOS_PER_REQUEST = 4;
/** Context window requested from Ollama (each 1024px photo is roughly 1–1.5k tokens). */
const LOCAL_CONTEXT_TOKENS = 16384;
const MAX_URL_LENGTH = 300;
/**
 * Hard cap on reply length. A full reply is ~1–2k tokens; small local models can otherwise get stuck repeating list
 * items until the context window fills (seen with qwen2.5vl:7b: 10k+ tokens, ~5 minutes, then a cut-off reply).
 */
export const LOCAL_MAX_REPLY_TOKENS = 3072;

const list = (maxItems: number, maxLength: number) =>
  ({ type: 'array', maxItems, items: { type: 'string', maxLength } }) as const;
const text = (maxLength: number) => ({ type: 'string', maxLength }) as const;

/**
 * The reply schema with size bounds (from AI_ANALYSIS_LIMITS). Ollama compiles `format` into a grammar, so these
 * bounds make a runaway reply impossible rather than merely discouraged. Same shape as STYLE_ANALYSIS_REPLY_SCHEMA.
 */
export const LOCAL_REPLY_SCHEMA = {
  type: 'object',
  properties: {
    summary: text(L.summary),
    styleWords: list(L.styleWords, L.keywordLength),
    colors: list(L.colors, L.keywordLength),
    keywords: list(L.keywords, L.keywordLength),
    formalityLean: { type: ['integer', 'null'] },
    formulas: {
      type: 'array',
      maxItems: L.formulas,
      items: {
        type: 'object',
        properties: {
          name: text(L.formulaName),
          description: text(L.formulaDescription),
          pieceKeywords: list(L.pieceKeywords, L.keywordLength),
          ownedItemIds: list(L.ownedItemIds, L.keywordLength),
        },
        required: ['name', 'description', 'pieceKeywords', 'ownedItemIds'],
        additionalProperties: false,
      },
    },
    shoppingList: {
      type: 'array',
      maxItems: L.shoppingList,
      items: {
        type: 'object',
        properties: {
          name: text(L.suggestionName),
          category: text(L.keywordLength),
          color: { type: ['string', 'null'], maxLength: L.keywordLength },
          reason: text(L.suggestionReason),
          pairsWithItemIds: list(L.pairsWithItemIds, L.keywordLength),
        },
        required: ['name', 'category', 'color', 'reason', 'pairsWithItemIds'],
        additionalProperties: false,
      },
    },
  },
  required: ['summary', 'styleWords', 'colors', 'keywords', 'formalityLean', 'formulas', 'shoppingList'],
  additionalProperties: false,
} as const;

export class InvalidLocalAiUrlError extends Error {
  constructor() {
    super('Enter the full https:// address of your computer, e.g. https://my-mac.tail1234.ts.net');
    this.name = 'InvalidLocalAiUrlError';
  }
}

const isLoopback = (hostname: string) =>
  hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname.endsWith('.localhost');

/**
 * Normalises a local AI address to its origin (no trailing slash or path). HTTPS is required, because the app is
 * served over HTTPS and browsers block plain-HTTP requests from it — except loopback, for using the app on the
 * computer that runs Ollama.
 */
export function cleanLocalAiUrl(input: string): string {
  const trimmed = input.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_URL_LENGTH) throw new InvalidLocalAiUrlError();
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    throw new InvalidLocalAiUrlError();
  }
  if (url.username || url.password) throw new InvalidLocalAiUrlError();
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url.hostname))) {
    throw new InvalidLocalAiUrlError();
  }
  return url.origin;
}

/** Cleans a model name such as "qwen2.5vl:7b". */
export function cleanLocalModel(input: string): string {
  const trimmed = input.trim();
  if (!/^[\w.\-/:]{1,100}$/.test(trimmed)) throw new Error('Enter the model name exactly as Ollama lists it.');
  return trimmed;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const errorText = async (response: Response): Promise<string> => {
  try {
    const body: unknown = await response.json();
    if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') return body.error;
  } catch {
    // Not JSON; the status alone is reported below.
  }
  return `HTTP ${response.status}`;
};

/** Maps an Ollama error response to a friendly error (the detail is logged, never shown raw). */
function toLocalError(status: number, detail: string): StyleAnalysisError {
  console.error('Local AI request failed', status, detail);
  const lower = detail.toLowerCase();
  if (status === 404 || lower.includes('not found')) return new StyleAnalysisError('local-model');
  if (lower.includes('image') || lower.includes('vision') || lower.includes('multimodal')) return new StyleAnalysisError('local-no-vision');
  if (status === 403) return new StyleAnalysisError('local-forbidden');
  return new StyleAnalysisError('local-failed');
}

export function createOllamaStyleAnalysisClient(
  config: { url: string; model: string },
  fetchImpl: FetchLike = (input, init) => fetch(input, init),
): StyleAnalysisClient {
  const base = cleanLocalAiUrl(config.url);
  return {
    model: `local:${config.model}`,
    maxPhotosPerRequest: LOCAL_PHOTOS_PER_REQUEST,
    async analyze(request: StyleAnalysisRequest): Promise<unknown> {
      let response: Response;
      try {
        response = await fetchImpl(`${base}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: config.model,
            stream: false,
            format: LOCAL_REPLY_SCHEMA,
            options: {
              num_ctx: LOCAL_CONTEXT_TOKENS,
              num_predict: LOCAL_MAX_REPLY_TOKENS,
              temperature: 0.2,
              repeat_penalty: 1.1,
            },
            messages: [
              { role: 'system', content: request.system },
              { role: 'user', content: request.text, images: request.images.map((image) => image.data) },
            ],
          }),
        });
      } catch (cause) {
        // Network failure, blocked by CORS, or the computer/Tailscale is off: the browser can't tell these apart.
        console.error('Local AI could not be reached', cause);
        throw new StyleAnalysisError('local-unreachable', { cause });
      }
      if (!response.ok) throw toLocalError(response.status, await errorText(response));
      return readOllamaReply(await response.json().catch((cause: unknown) => {
        throw new StyleAnalysisError('invalid-reply', { cause });
      }));
    },
  };
}

/** Reads `message.content` from an Ollama chat reply and parses it as JSON. Throws StyleAnalysisError. */
export function readOllamaReply(body: unknown): unknown {
  if (!body || typeof body !== 'object') throw new StyleAnalysisError('invalid-reply');
  const record = body as { message?: { content?: unknown }; done_reason?: unknown };
  if (record.done_reason === 'length') throw new StyleAnalysisError('truncated');
  const content = record.message?.content;
  if (typeof content !== 'string') throw new StyleAnalysisError('invalid-reply');
  try {
    return JSON.parse(content) as unknown;
  } catch (cause) {
    throw new StyleAnalysisError('invalid-reply', { cause });
  }
}

export type LocalAiCheck =
  | { ok: true; models: string[]; hasModel: boolean }
  | { ok: false; error: StyleAnalysisError };

/** "Test connection": lists the computer's models and whether the chosen one is installed. */
export async function checkLocalAi(
  config: { url: string; model: string },
  fetchImpl: FetchLike = (input, init) => fetch(input, init),
): Promise<LocalAiCheck> {
  let base: string;
  try {
    base = cleanLocalAiUrl(config.url);
  } catch {
    return { ok: false, error: new StyleAnalysisError('local-unreachable') };
  }
  let response: Response;
  try {
    response = await fetchImpl(`${base}/api/tags`);
  } catch (cause) {
    console.error('Local AI could not be reached', cause);
    return { ok: false, error: new StyleAnalysisError('local-unreachable', { cause }) };
  }
  if (!response.ok) return { ok: false, error: toLocalError(response.status, await errorText(response)) };
  let body: unknown;
  try {
    body = await response.json();
  } catch (cause) {
    return { ok: false, error: new StyleAnalysisError('invalid-reply', { cause }) };
  }
  const list = body && typeof body === 'object' && 'models' in body && Array.isArray(body.models) ? body.models : [];
  const models = list
    .map((entry: unknown) =>
      entry && typeof entry === 'object' && 'name' in entry && typeof entry.name === 'string' ? entry.name : null,
    )
    .filter((name): name is string => name !== null);
  const wanted = config.model.includes(':') ? config.model : `${config.model}:latest`;
  return { ok: true, models, hasModel: models.includes(wanted) };
}
