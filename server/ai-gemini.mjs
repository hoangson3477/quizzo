import { AIError, modelName } from './gemini-http.mjs';

function readStructured(text, validate) {
  try {
    const value = JSON.parse(text);
    if (validate(value) !== true) throw new Error();
    return value;
  } catch {
    throw new AIError('invalid_response');
  }
}

export function createGeminiGeneration(request, model) {
  return async (input = {}) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AIError('invalid_input');
    const { prompt, systemInstruction, maxOutputTokens, temperature, topP, schema, validate } = input;
    if (typeof prompt !== 'string' || !prompt.trim() ||
        (systemInstruction !== undefined && typeof systemInstruction !== 'string') ||
        (maxOutputTokens !== undefined && (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1)) ||
        (temperature !== undefined && (!Number.isFinite(temperature) || temperature < 0 || temperature > 2)) ||
        (topP !== undefined && (!Number.isFinite(topP) || topP <= 0 || topP > 1)) ||
        (schema !== undefined && (!schema || typeof schema !== 'object' || Array.isArray(schema) || typeof validate !== 'function')) ||
        (schema === undefined && validate !== undefined)) {
      throw new AIError('invalid_input');
    }

    const id = modelName(model);
    const data = await request(id, 'generateContent', {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      ...(systemInstruction?.trim() ? { systemInstruction: { parts: [{ text: systemInstruction }] } } : {}),
      generationConfig: {
        maxOutputTokens, temperature, topP,
        ...(schema !== undefined ? { responseMimeType: 'application/json', responseJsonSchema: schema } : {})
      }
    });

    if (!data || typeof data !== 'object' || Array.isArray(data) || data.error ||
        (data.candidates !== undefined && !Array.isArray(data.candidates))) {
      throw new AIError('invalid_response');
    }
    const candidate = data.candidates?.[0];
    if (data.promptFeedback?.blockReason ||
        ['SAFETY', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'RECITATION', 'SPII'].includes(candidate?.finishReason)) {
      throw new AIError('blocked_response');
    }
    if (candidate?.finishReason === 'MAX_TOKENS') throw new AIError('incomplete_response');
    if (candidate && candidate.finishReason !== 'STOP') throw new AIError('invalid_response');
    const parts = candidate?.content?.parts;
    if (parts !== undefined && !Array.isArray(parts)) throw new AIError('invalid_response');
    const text = parts?.filter(part => part?.thought !== true && typeof part?.text === 'string')
      .map(part => part.text).join('').trim();
    if (!text) throw new AIError('missing_content');

    const usage = {};
    for (const [source, target] of [
      ['promptTokenCount', 'inputTokens'],
      ['candidatesTokenCount', 'outputTokens'],
      ['totalTokenCount', 'totalTokens']
    ]) {
      const count = data.usageMetadata?.[source];
      if (Number.isSafeInteger(count) && count >= 0) usage[target] = count;
    }
    const value = schema === undefined ? null : readStructured(text, validate);
    return { text, value, model: id, usage };
  };
}
