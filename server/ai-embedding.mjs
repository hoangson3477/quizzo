import { AIError, modelName } from './gemini-http.mjs';

const maxBatchSize = 16;

function embedInput(text, dimensions) {
  if (typeof text !== 'string' || !text.trim()) throw new AIError('invalid_input');
  return { content: { parts: [{ text }] }, outputDimensionality: dimensions };
}

function vector(embedding, dimensions) {
  const values = embedding?.values;
  if (!Array.isArray(values) || values.length !== dimensions || !values.every(Number.isFinite)) {
    throw new AIError('invalid_embedding');
  }
  return values;
}

export function createGeminiEmbedding(request, model, dimensionSetting) {
  function config() {
    const id = modelName(model);
    const dimensions = /^\d+$/.test(String(dimensionSetting)) ? Number(dimensionSetting) : NaN;
    if (!Number.isInteger(dimensions) || dimensions < 128 || dimensions > 3072) {
      throw new AIError('invalid_configuration');
    }
    return { model: id, dimensions };
  }

  return {
    async embed(text) {
      const metadata = config();
      const data = await request(metadata.model, 'embedContent', embedInput(text, metadata.dimensions));
      return { ...metadata, vector: vector(data?.embedding, metadata.dimensions) };
    },

    async embedBatch(texts) {
      if (!Array.isArray(texts) || texts.length === 0 || texts.length > maxBatchSize) {
        throw new AIError('invalid_input');
      }
      const metadata = config();
      const requests = Array.from(texts, text => ({
        model: 'models/' + metadata.model,
        ...embedInput(text, metadata.dimensions)
      }));
      const data = await request(metadata.model, 'batchEmbedContents', { requests });
      if (!Array.isArray(data?.embeddings) || data.embeddings.length !== texts.length) {
        throw new AIError('invalid_embedding');
      }
      return { ...metadata, vectors: data.embeddings.map(item => vector(item, metadata.dimensions)) };
    }
  };
}
