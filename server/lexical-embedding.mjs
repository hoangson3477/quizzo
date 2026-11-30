export const lexicalModel = 'quizzo-lexical-v1';

// Signed feature hashing maps identical Unicode terms to identical dimensions at ingestion and query time.
export function lexicalEmbedding(dimensions) {
  function vector(text) {
    const values = new Array(dimensions).fill(0);
    const tokens = text.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    for (const term of new Set(tokens.length ? tokens : [text.trim()])) {
      let hash = 2166136261;
      for (let i = 0; i < term.length; i++) hash = Math.imul(hash ^ term.charCodeAt(i), 16777619);
      values[(hash >>> 1) % dimensions] += hash & 1 ? 1 : -1;
    }
    if (!values.some(Boolean)) values[0] = 1;
    const norm = Math.sqrt(values.reduce((sum,n)=>sum+n*n,0));
    return values.map(n=>n/norm);
  }
  return {
    embed: async text => ({model:lexicalModel, dimensions, vector:vector(text)}),
    embedBatch: async texts => ({model:lexicalModel, dimensions, vectors:texts.map(vector)})
  };
}
