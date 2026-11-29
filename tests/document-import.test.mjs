import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { extractStructuredDocument, extractDocument } from '../server/document-import.mjs';
import { handleTeacherAI } from '../server/teacher-ai.mjs';
import { chunkDocument, chunkSettings } from '../server/document-chunking.mjs';
import { documentTypes, validateDocumentUpload } from '../server/document-service.mjs';

function office(files) {
  const entries = {
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    'docProps/core.xml': '<cp:coreProperties xmlns:cp="core" xmlns:dc="dc"><dc:title>Tài liệu &amp; Notes</dc:title></cp:coreProperties>',
    ...files
  };
  return zipSync(Object.fromEntries(Object.entries(entries).map(([name, value]) => [name, strToU8(value)])));
}
const extract = (type, bytes) => extractStructuredDocument({ name: 'Tài liệu.' + type, mime: documentTypes[type], bytes });

function pdf(pages) {
  const count = 3 + pages.length * 2;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map((_, i) => 4 + 2 * i + ' 0 R').join(' ') + '] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ];
  for (const [index, text] of pages.entries()) {
    const stream = text ? 'BT /F1 12 Tf 72 700 Td (' + text + ') Tj ET' : '';
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ' +
      (5 + index * 2) + ' 0 R >>');
    objects.push('<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream');
  }
  let source = '%PDF-1.4\n';
  const offsets = ['0000000000 65535 f \n'];
  objects.forEach((object, index) => {
    offsets.push(String(source.length).padStart(10, '0') + ' 00000 n \n');
    source += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
  });
  return strToU8(source + 'xref\n0 ' + (count + 1) + '\n' + offsets.join('') +
    'trailer\n<< /Size ' + (count + 1) + ' /Root 1 0 R >>\nstartxref\n' + source.length + '\n%%EOF\n');
}

const word = office({
  'word/document.xml': '<w:document xmlns:w="word" xmlns:m="math"><w:body>' +
    '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Phân số</w:t></w:r></w:p>' +
    '<w:p><w:r><w:t>Giá trị &amp; lesson: </w:t></w:r><m:oMath><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num>' +
    '<m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath></w:p>' +
    '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Cột A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Ω</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
    '</w:body></w:document>'
});

test('upload checks allowed extensions, MIME, filename and exact byte range', () => {
  for (const [ext, mime] of Object.entries(documentTypes)) {
    assert.equal(validateDocumentUpload({ name: 'Tệp.' + ext, mime, size: 20 }).mime_type, mime);
  }
  for (const [input, code] of [
    [{ name: 'lesson.exe', size: 10 }, 'UNSUPPORTED_DOCUMENT'],
    [{ name: '../sample.pdf', size: 12 }, 'INVALID_FILENAME'],
    [{ name: 'file.pdf', mime: 'image/png', size: 10 }, 'DOCUMENT_MIME_MISMATCH'],
    [{ name: 'file.txt', size: 0 }, 'DOCUMENT_EMPTY'],
    [{ name: 'file.txt', size: 2097153 }, 'DOCUMENT_TOO_LARGE']
  ]) assert.throws(() => validateDocumentUpload(input), { code });
});

test('real PDF bytes preserve pages and identify empty scanned pages', async () => {
  const doc = await extract('pdf', pdf(['First page text.', '', 'Third page text.']));
  assert.deepEqual(doc.blocks.map(b => b.location.pageNumber), [1, 3]);
  assert.equal(doc.warnings[0].code, 'page_requires_ocr');
  assert.deepEqual(chunkDocument(doc.blocks).map(c => c.locator.pageNumber), [1, 3]);
  const base64 = Buffer.from(pdf(['Lesson on fractions with readable text.'])).toString('base64');
  assert.match(await extractDocument({ name: 'lesson.pdf', base64 }), /fractions/);
  const lecture = await handleTeacherAI(new Request('https://quizzo.test/api/teacher/pdf-import', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ base64 })
  }), {}, async () => Response.json({ plan: 'pro' }));
  assert.deepEqual(await lecture.json(), { pages: 1 });
  await assert.rejects(extract('pdf', pdf([''])), { code: 'DOCUMENT_REQUIRES_OCR' });
  await assert.rejects(extract('pdf', strToU8('%PDF-1.4\nnot a PDF')), { code: 'DOCUMENT_CORRUPT' });
  await assert.rejects(extract('pdf', strToU8('not a PDF')), { code: 'DOCUMENT_SIGNATURE' });
});

test('DOCX preserves heading, cell order, symbols, and a readable math fraction', async () => {
  const doc = await extract('docx', word);
  assert.equal(doc.title, 'Tài liệu & Notes');
  assert.deepEqual(doc.blocks.map(b => b.kind), ['heading', 'paragraph', 'table']);
  assert.equal(doc.blocks[1].location.sectionTitle, 'Phân số');
  assert.match(doc.blocks[1].text, /Giá trị & lesson: \(1\)\/\(2\)/);
  assert.equal(doc.blocks[2].text, 'Cột A\tΩ');
  const legacy = await extractDocument({ name: 'legacy.docx', base64: Buffer.from(word).toString('base64') });
  assert.match(legacy, /Phân số/);
  await assert.rejects(extract('docx', office({ 'word/document.xml': '<broken>' })), { code: 'DOCUMENT_CORRUPT' });
});

test('PPTX uses presentation relationship order and reports an unreadable slide', async () => {
  const slides = office({
    'ppt/presentation.xml': '<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId r:id="rB"/><p:sldId r:id="missing"/><p:sldId r:id="rA"/></p:sldIdLst></p:presentation>',
    'ppt/_rels/presentation.xml.rels': '<Relationships><Relationship Id="rA" Target="slides/slide1.xml"/><Relationship Id="rB" Target="slides/slide2.xml"/></Relationships>',
    ...Object.fromEntries(['First', 'Second'].map((label, i) => ['ppt/slides/slide' + (i + 1) + '.xml',
      '<p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>' +
      '<p:txBody><a:p><a:r><a:t>' + label + '</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>']))
  });
  const doc = await extract('pptx', slides);
  assert.deepEqual(doc.blocks.map(b => [b.text, b.location.slideNumber]), [['Second', 1], ['First', 3]]);
  assert.deepEqual(doc.warnings, [{ code: 'partial_extraction', part: 2 }]);
});

test('XLSX preserves sheet names, rows, cell references and formulas', async () => {
  const workbook = office({
    'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="Lớp 10" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>Điểm</t></si></sst>',
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row r="2"><c r="A2" t="s"><v>0</v></c>' +
      '<c r="B2"><f>2+2</f><v>4</v></c><c r="C2" t="inlineStr"><is><t>Note</t></is></c></row></sheetData></worksheet>'
  });
  const doc = await extract('xlsx', workbook);
  assert.deepEqual(doc.blocks[0].location, { sheetName: 'Lớp 10', rowNumber: 2 });
  assert.equal(doc.blocks[0].text, 'A2: Điểm\tB2: =2+2 (4)\tC2: Note');
});

test('TXT supports UTF-8 and BOM UTF-16 while rejecting encoding and placeholder-only content', async () => {
  const doc = await extract('txt', strToU8('Tự học.\r\n\r\nLearn by doing.'));
  assert.equal(doc.blocks.length, 2);
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Học với π', 'utf16le')]);
  assert.equal((await extract('txt', utf16)).blocks[0].text, 'Học với π');
  await assert.rejects(extract('txt', strToU8('  \n  ')), { code: 'DOCUMENT_EMPTY' });
  await assert.rejects(extract('txt', new Uint8Array([0xff, 0xa1])), { code: 'DOCUMENT_ENCODING' });
});

test('CSV preserves rows and quoted fields with line breaks', async () => {
  const doc = await extract('csv', strToU8('Tên,Điểm\r\n"Nguyễn, A",10\r\n"Bình\nAn",8'));
  assert.deepEqual(doc.blocks.map(b => b.text), ['Tên,Điểm', '"Nguyễn, A",10', '"Bình\nAn",8']);
  assert.deepEqual(doc.blocks.map(b => b.location.rowNumber), [1, 2, 3]);
  await assert.rejects(extract('csv', strToU8('Tên,Điểm\n"Chưa đóng')), { code: 'DOCUMENT_CORRUPT' });
});

test('chunker groups by structure and keeps page, section, table and exact normalized offsets', () => {
  const blocks = ['Một phần có công thức π = 3.14.', 'Second topic uses fractions.', 'Trang thứ ba.'].map((text, i) => ({
    text: 'Đầu trang\n' + text + '\nCuối trang', kind: 'page', location: { pageNumber: i + 1 }
  }));
  blocks.push({ text: 'Tiêu đề\tΣ', kind: 'table', location: { sheetName: 'Bảng điểm', rowNumber: 1 } });
  blocks.push({ text: '21\t√5', kind: 'table', location: { sheetName: 'Bảng điểm', rowNumber: 2 } });
  const chunks = chunkDocument(blocks);
  assert.deepEqual(chunks.slice(0, 3).map(c => c.locator.pageNumber), [1, 2, 3]);
  assert.equal(chunks[0].content, 'Một phần có công thức π = 3.14.');
  assert.equal(chunks[1].locator.startOffset, chunks[0].content.length + 2);
  assert.equal(chunks[3].content, 'Tiêu đề\tΣ\n\n21\t√5');
  assert.equal(chunks[3].locator.endRowNumber, 2);
});

test('long mixed language sections split at sentence boundaries, overlap and preserve Unicode', () => {
  const sentences = Array.from({ length: 120 }, (_, i) => 'Mục ' + i + ' explains tỷ lệ và ký hiệu ∑.');
  const blocks = [
    { text: sentences.join(' '), kind: 'paragraph', location: { sectionTitle: 'Section 1', blockNumber: 1 } },
    { text: '🐈'.repeat(1000), kind: 'paragraph', location: { sectionTitle: 'Section 2', blockNumber: 2 } }
  ];
  const chunks = chunkDocument(blocks, chunkSettings(400, 100));
  const first = chunks.filter(chunk => chunk.locator.sectionTitle === 'Section 1');
  assert.ok(first.length > 3);
  assert.ok(first.every(chunk => chunk.content.endsWith('.')));
  assert.ok(first[1].locator.startOffset < first[0].locator.endOffset);
  assert.equal(chunks.at(-1).locator.sectionTitle, 'Section 2');
  assert.ok(chunks.every(chunk => Buffer.byteLength(chunk.content) <= 1200 && !chunk.content.includes('�')));
});
