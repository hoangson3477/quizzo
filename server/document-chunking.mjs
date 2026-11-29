import { GameError } from './errors.mjs';

export const chunkingVersion = 1;
export const maxDocumentChunks = 400;
const encoder = new TextEncoder();
const sentenceSegmenter = new Intl.Segmenter('vi', { granularity: 'sentence' });

export function chunkSettings(targetTokens = 640, overlapTokens = 96) {
  const target = Number(targetTokens), overlap = Number(overlapTokens);
  if (!Number.isInteger(target) || target < 400 || target > 800 ||
      !Number.isInteger(overlap) || overlap < 0 || overlap > 120 || overlap >= target) {
    throw new GameError('Cấu hình chia đoạn không hợp lệ.', 500, 'DOCUMENT_INVALID_PROFILE');
  }
  return { targetTokens: target, overlapTokens: overlap, chunkingVersion };
}

function cleanText(text, table) {
  const normalized = text.normalize('NFC').replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000e-\u001f\u007f\ufeff]/g, '').replace(/\f/g, '\n\n');
  if (table) return normalized.trim();
  return normalized.split('\n').map(line => line.trim().replace(/[ \t]+/g, ' ')).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim();
}

function recurringLine(pages, side) {
  const counts = new Map();
  for (const lines of pages) {
    const value = lines.at(side) ?? '';
    if (lines.length >= 3 && value.length >= 3 && value.length <= 100) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, count]) => count >= Math.max(3, Math.ceil(pages.length * 0.7))).map(([line]) => line));
}

export function normalizeDocumentBlocks(blocks) {
  const cleaned = blocks.map(block => ({ ...block, text: cleanText(block.text, block.kind === 'table') }));
  const pages = cleaned.filter(block => block.kind === 'page').map(block => block.text.split('\n').filter(Boolean));
  const headers = recurringLine(pages, 0), footers = recurringLine(pages, -1);
  let offset = 0;
  return cleaned.flatMap(block => {
    let text = block.text;
    if (block.kind === 'page') {
      const lines = text.split('\n');
      if (headers.has(lines[0])) lines.shift();
      if (footers.has(lines.at(-1))) lines.pop();
      text = lines.join('\n').trim();
    }
    if (!text) return [];
    const normalized = { ...block, text, offset };
    offset += text.length + 2;
    return [normalized];
  });
}

function key(block) {
  const loc = block.location;
  return JSON.stringify([loc.pageNumber, loc.slideNumber, loc.sheetName, loc.sectionTitle,
    block.kind === 'table' ? loc.blockNumber ?? 'table' : null]);
}

function span(text, index, from) {
  const content = text.trim();
  return content ? { start: from + index + text.indexOf(content), end: from + index + text.indexOf(content) + content.length } : null;
}

function units(block, budget) {
  const atoms = [];
  const add = (text, offset) => {
    const p = span(text, offset, block.offset);
    if (p) atoms.push({ ...p, bytes: encoder.encode(text.trim()).length, location: block.location });
  };
  const input = block.kind === 'table' ? [{ segment: block.text, index: 0 }] : sentenceSegmenter.segment(block.text);
  for (const { segment, index } of input) {
    if (encoder.encode(segment).length <= budget) {
      add(segment, index);
      continue;
    }
    let start = 0, length = 0, lastBoundary = 0, bytes = 0;
    for (const character of segment) {
      const width = encoder.encode(character).length;
      if (bytes + width > budget) {
        const cut = lastBoundary > start ? lastBoundary : length;
        add(segment.slice(start, cut), index + start);
        start = cut;
        bytes = encoder.encode(segment.slice(start, length)).length;
      }
      length += character.length;
      bytes += width;
      if (/\s/u.test(character)) lastBoundary = length;
    }
    add(segment.slice(start), index + start);
  }
  return atoms;
}

export function chunkDocument(blocks, settings = chunkSettings()) {
  // Approximate budget: three UTF-8 bytes per token. Provider tokenization can differ.
  const budget = settings.targetTokens * 3;
  const overlap = settings.overlapTokens * 3;
  const normalized = normalizeDocumentBlocks(blocks);
  const text = normalized.map(block => block.text).join('\n\n');
  if (encoder.encode(text).length > 256 * 1024) {
    throw new GameError('Văn bản trích xuất vượt 256 KiB.', 400, 'DOCUMENT_TOO_COMPLEX');
  }
  const groups = [];
  for (const block of normalized) {
    const previous = groups.at(-1);
    const blockKey = key(block);
    const atoms = units(block, budget);
    if (previous?.key === blockKey) for (const atom of atoms) previous.atoms.push(atom);
    else groups.push({ key: blockKey, atoms });
  }
  const chunks = [];
  for (const { atoms } of groups) {
    for (let start = 0; start < atoms.length;) {
      let end = start + 1, bytes = atoms[start].bytes;
      while (end < atoms.length && bytes + atoms[end].bytes + 2 <= budget) {
        bytes += atoms[end++].bytes + 2;
      }
      const first = atoms[start], last = atoms[end - 1];
      const firstLoc = first.location, lastLoc = last.location;
      const locator = { ...firstLoc, startOffset: first.start, endOffset: last.end };
      if (lastLoc.blockNumber !== undefined && lastLoc.blockNumber !== firstLoc.blockNumber) locator.endBlockNumber = lastLoc.blockNumber;
      if (lastLoc.rowNumber !== undefined && lastLoc.rowNumber !== firstLoc.rowNumber) locator.endRowNumber = lastLoc.rowNumber;
      chunks.push({ chunk_index: chunks.length, content: text.slice(first.start, last.end), locator });
      if (chunks.length > maxDocumentChunks) throw new GameError('Tài liệu tạo quá nhiều đoạn.', 400, 'DOCUMENT_TOO_COMPLEX');
      if (end === atoms.length) break;
      let next = end, reused = 0;
      while (next > start + 1 && reused + atoms[next - 1].bytes + 2 <= overlap &&
        reused + atoms[next - 1].bytes + atoms[end].bytes + 4 <= budget) {
        reused += atoms[--next].bytes + 2;
      }
      start = next;
    }
  }
  return chunks;
}
