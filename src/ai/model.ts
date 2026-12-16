import { AI_CONFIG } from '../config';

export const AI_MODEL = AI_CONFIG.chatModel;

export function extractAiText(response: unknown): string {
  if (typeof response !== 'object' || response === null) {
    return '';
  }
  if ('choices' in response && Array.isArray((response as { choices?: unknown }).choices)) {
    const firstChoice = (response as { choices: Array<{ message?: { content?: unknown } }> }).choices[0];
    if (typeof firstChoice?.message?.content === 'string') {
      return firstChoice.message.content;
    }
  }
  if ('response' in response) {
    return String((response as { response?: unknown }).response ?? '');
  }
  return '';
}
