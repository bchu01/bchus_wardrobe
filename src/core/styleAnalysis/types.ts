/**
 * Boundary for the optional, user-triggered ONLINE analysis of the "My style" album (the app's only online
 * feature). The provider sits behind StyleAnalysisClient so it can be replaced, and tests never touch the network.
 */

/** A photo re-encoded for sending: JPEG, long edge ≤ ANALYSIS_PHOTO_EDGE, base64 without a data: prefix. */
export interface EncodedPhoto {
  mediaType: 'image/jpeg';
  data: string;
}

/** One request: the photos of one chunk plus the instructions and the wardrobe as text. */
export interface StyleAnalysisRequest {
  system: string;
  images: EncodedPhoto[];
  text: string;
}

export interface StyleAnalysisClient {
  /** Model id recorded on the result, e.g. "claude-opus-5-6" or "local:qwen2.5vl:7b". */
  readonly model: string;
  /** Most photos per request for this provider (defaults to MAX_PHOTOS_PER_REQUEST). */
  readonly maxPhotosPerRequest?: number;
  /**
   * Sends one request and returns the model's parsed JSON reply (not yet validated — see normalizeChunkReply).
   * Rejects with StyleAnalysisError.
   */
  analyze(request: StyleAnalysisRequest): Promise<unknown>;
}

export type StyleAnalysisErrorKind =
  | 'auth'
  | 'billing'
  | 'rate-limit'
  | 'overloaded'
  | 'offline'
  | 'too-large'
  | 'refusal'
  | 'truncated'
  | 'schema'
  | 'invalid-reply'
  | 'no-photos'
  | 'cancelled'
  | 'local-unreachable'
  | 'local-model'
  | 'local-no-vision'
  | 'local-forbidden'
  | 'local-failed'
  | 'unknown';

const MESSAGES: Record<StyleAnalysisErrorKind, string> = {
  auth: 'Your API key was rejected. Check it at console.anthropic.com and save it again.',
  billing: 'Your Anthropic account couldn’t be charged. Check your credit balance and spend limit at console.anthropic.com.',
  'rate-limit': 'Too many requests right now. Wait a minute and try again.',
  overloaded: 'The analysis service is busy right now. Try again in a few minutes.',
  offline: 'You’re offline or the service can’t be reached. Check your connection and try again.',
  'too-large': 'The photos were too large to send. Try again with fewer photos.',
  refusal: 'The analysis was declined for these photos. Try removing photos that aren’t outfits and analyse again.',
  truncated: 'The analysis was cut short. Try again, or with fewer photos.',
  schema: 'The analysis came back in an unexpected format and was discarded. Try again.',
  'invalid-reply': 'The analysis came back in an unexpected format and was discarded. Try again.',
  'no-photos': 'None of your inspiration photos could be prepared for sending.',
  cancelled: 'Analysis cancelled. Nothing was changed.',
  'local-unreachable':
    'Couldn’t reach your computer. Check it’s on and awake, Ollama is running, and Tailscale is connected on both devices.',
  'local-model': 'Your computer doesn’t have that model yet. Download it in Ollama, or check the model name.',
  'local-no-vision': 'That model can’t look at photos. Choose a vision model, e.g. qwen2.5vl:7b.',
  'local-forbidden': 'Your computer refused the request. Allow this app in Ollama’s settings (OLLAMA_ORIGINS) and restart Ollama.',
  'local-failed': 'The local AI hit an error. Try again, or restart Ollama on your computer.',
  unknown: 'The analysis failed. Nothing was changed. Try again later.',
};

/** User-facing error: `message` is safe to show. */
export class StyleAnalysisError extends Error {
  readonly kind: StyleAnalysisErrorKind;

  constructor(kind: StyleAnalysisErrorKind, options?: ErrorOptions) {
    super(MESSAGES[kind], options);
    this.name = 'StyleAnalysisError';
    this.kind = kind;
  }
}

/** Which AI runs the album analysis. */
export type AnalysisProviderConfig =
  | { kind: 'anthropic'; apiKey: string }
  | { kind: 'local'; url: string; model: string };
