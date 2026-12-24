/**
 * Anthropic (Claude) implementation of StyleAnalysisClient.
 *
 * The SDK is loaded with a dynamic import() only when the user starts an analysis, so the offline core bundle does
 * not grow. Requests go straight from this device to api.anthropic.com with the user's OWN key (bring-your-own-key):
 * there is no app server. That is why `dangerouslyAllowBrowser` is set — the usual risk it guards against (shipping
 * a developer's secret key to every visitor) doesn't apply when the key belongs to the person holding the phone and
 * never leaves it except to call Anthropic.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { STYLE_ANALYSIS_REPLY_SCHEMA } from './prompt';
import { StyleAnalysisError, type StyleAnalysisClient, type StyleAnalysisRequest } from './types';

/** The one place the model id is set. */
export const STYLE_ANALYSIS_MODEL = 'claude-opus-5-6';
const MAX_TOKENS = 16000;

type Sdk = typeof import('@anthropic-ai/sdk');

export function createAnthropicStyleAnalysisClient(apiKey: string): StyleAnalysisClient {
  return {
    model: STYLE_ANALYSIS_MODEL,
    async analyze(request: StyleAnalysisRequest): Promise<unknown> {
      let sdk: Sdk;
      let jsonSchemaOutputFormat: typeof import('@anthropic-ai/sdk/helpers/json-schema').jsonSchemaOutputFormat;
      try {
        [sdk, { jsonSchemaOutputFormat }] = await Promise.all([
          import('@anthropic-ai/sdk'),
          import('@anthropic-ai/sdk/helpers/json-schema'),
        ]);
      } catch (cause) {
        // The SDK chunk couldn't be loaded — almost always because the device is offline.
        throw new StyleAnalysisError('offline', { cause });
      }
      const client = new sdk.default({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
      let message: Anthropic.Message;
      try {
        message = await client.messages.create({
          model: STYLE_ANALYSIS_MODEL,
          max_tokens: MAX_TOKENS,
          // Thinking is always on for this model; effort sets its depth. No sampling params or prefill.
          output_config: { effort: 'medium', format: jsonSchemaOutputFormat(STYLE_ANALYSIS_REPLY_SCHEMA) },
          system: request.system,
          messages: [
            {
              role: 'user',
              content: [
                ...request.images.map((image) => ({
                  type: 'image' as const,
                  source: { type: 'base64' as const, media_type: image.mediaType, data: image.data },
                })),
                { type: 'text' as const, text: request.text },
              ],
            },
          ],
        });
      } catch (error) {
        throw toStyleAnalysisError(error, sdk);
      }
      return readStructuredReply(message);
    },
  };
}

/** Checks why the model stopped before reading, then parses the JSON text. Throws StyleAnalysisError. */
export function readStructuredReply(message: Pick<Anthropic.Message, 'stop_reason' | 'content'>): unknown {
  switch (message.stop_reason) {
    case 'end_turn':
      break;
    case 'refusal':
      throw new StyleAnalysisError('refusal');
    case 'max_tokens':
    case 'model_context_window_exceeded':
      throw new StyleAnalysisError('truncated');
    case 'schema_enforcement_failed':
      throw new StyleAnalysisError('schema');
    default:
      throw new StyleAnalysisError('invalid-reply');
  }
  const text = message.content
    .map((block) => (block.type === 'text' ? block.text : ''))
    .join('')
    .trim();
  try {
    return JSON.parse(text) as unknown;
  } catch (cause) {
    throw new StyleAnalysisError('invalid-reply', { cause });
  }
}

/**
 * Maps SDK errors to friendly StyleAnalysisErrors using the SDK's typed classes (most specific first). The original
 * is logged for debugging; SDK errors carry the response, never the request's key.
 */
export function toStyleAnalysisError(error: unknown, sdk: Pick<Sdk, 'default'>): StyleAnalysisError {
  if (error instanceof StyleAnalysisError) return error;
  console.error('Style analysis request failed', error);
  const A = sdk.default;
  const kind = (): ConstructorParameters<typeof StyleAnalysisError>[0] => {
    if (error instanceof A.AuthenticationError) return 'auth';
    if (error instanceof A.PermissionDeniedError) return 'auth';
    if (error instanceof A.RateLimitError) return 'rate-limit';
    // APIConnectionTimeoutError extends APIConnectionError.
    if (error instanceof A.APIConnectionError) return 'offline';
    if (error instanceof A.APIError) {
      if (error.status === 402) return 'billing';
      if (error.status === 413) return 'too-large';
      if (error.status === 529 || error.status === 503) return 'overloaded';
    }
    return 'unknown';
  };
  return new StyleAnalysisError(kind(), { cause: error });
}
