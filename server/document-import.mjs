import { unzipSync, strFromU8 } from 'fflate';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { getDocumentProxy, extractText } from 'unpdf';
import { GameError } from './errors.mjs';
import { documentExtension, documentMaxBytes, documentTypes } from './document-service.mjs';

const parser=new XMLParser({ignoreAttributes:false,parseTagValue:false,processEntities:false,ignoreDeclaration:true});
const allText=value=>typeof value==='string'||typeof value==='number'?String(value):Array.isArray(value)?value.map(allText).join(' '):value&&typeof value==='object'?Object.entries(value).filter(([k])=>!k.startsWith('@_')).map(([,v])=>allText(v)).join(' '):'';
export async function extractDocument(file){
 if(!file||typeof file.name!=='string'||typeof file.base64!=='string'||file.base64.length>2800000)throw new Error('Tệp tối đa 2 MB.');
 const bytes=Uint8Array.from(atob(file.base64),c=>c.charCodeAt(0));if(bytes.length>2*1024*1024)throw new Error('Tệp tối đa 2 MB.');
 const ext=file.name.toLowerCase().split('.').pop();let content='';
 if(['txt','csv'].includes(ext))content=new TextDecoder().decode(bytes);
 else if(ext==='pdf'){
  const pdf=await getDocumentProxy(bytes,{maxImageSize:1000000,isEvalSupported:false,useSystemFonts:false});
  try{if(pdf.numPages>10)throw new Error('PDF tối đa 10 trang.');content=(await extractText(pdf,{mergePages:true})).text;}finally{await pdf.loadingTask.destroy();}
 }else if(['docx','xlsx'].includes(ext)){
  let total=0;
  const zip=unzipSync(bytes,{filter:entry=>{
   const keep=ext==='docx'?entry.name==='word/document.xml':/^xl\/(sharedStrings.xml|worksheets\/sheet\d+.xml)$/.test(entry.name);
   if(keep){total+=entry.originalSize;if(entry.originalSize>2000000||total>8000000)throw new Error('Tài liệu giải nén quá lớn.');}return keep;
  }});
  const parsed={};for(const [name,data]of Object.entries(zip)){const xml=strFromU8(data);if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw new Error('XML không được hỗ trợ.');parsed[name]=parser.parse(xml);}
  const arr=v=>v===undefined?[]:Array.isArray(v)?v:[v];
  if(ext==='docx')content=allText(parsed['word/document.xml']).replace(/&(amp|lt|gt|quot|apos);/g,(_,name)=>({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"})[name]);
  else{const strings=arr(parsed['xl/sharedStrings.xml']?.sst?.si).map(allText);for(const [name,sheet]of Object.entries(parsed))if(name.includes('worksheets/'))for(const row of arr(sheet.worksheet?.sheetData?.row))content+=arr(row.c).map(c=>c['@_t']==='s'?(strings[Number(c.v)]||''):c['@_t']==='inlineStr'?allText(c.is):String(c.v??'')).join('\t')+'\n';}
 }else throw new Error('Dùng PDF, DOCX, XLSX, CSV hoặc TXT. Tệp DOC/XLS cũ cần lưu lại thành DOCX/XLSX.');
 content=content.replace(/\u0000/g,'').trim();if(content.length<30)throw new Error('Không tìm thấy đủ chữ. PDF scan cần nhận dạng chữ trước.');
 if(content.length>24000)throw new Error('Tài liệu quá dài. Chọn phần tối đa khoảng 24.000 ký tự.');
 return content;
}

const orderedXml = new XMLParser({
  preserveOrder: true, ignoreAttributes: false, parseTagValue: false,
  processEntities: false, ignoreDeclaration: true, trimValues: false
});
const children = (node, tag) => (node ?? []).flatMap(item => item[tag] ? [item[tag]] : []);
const at = (node, tag) => children(node, tag)[0];
const attrs = (node, tag) => (node ?? []).filter(item => item[tag]).map(item => item[':@'] ?? {});
const decodeEntities = text => text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (literal, value) => {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  if (Object.hasOwn(named, value)) return named[value];
  if (!value.startsWith('#')) return literal;
  const number = value[1]?.toLowerCase() === 'x' ? parseInt(value.slice(2), 16) : Number(value.slice(1));
  return number > 0 && number <= 0x10ffff && !(number >= 0xd800 && number <= 0xdfff) ? String.fromCodePoint(number) : literal;
});
const plain = (node = []) => decodeEntities(node.map(part => part['#text'] ?? '').join(''));

function documentFailure(code, message) {
  return new GameError(message, 400, code);
}

function decodeDocumentText(bytes) {
  const bom = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' :
    bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  let text;
  try { text = new TextDecoder(bom, { fatal: true }).decode(bytes); }
  catch { throw documentFailure('DOCUMENT_ENCODING', 'Không đọc được mã hóa. Hãy lưu dưới dạng UTF-8 hoặc UTF-16 có BOM.'); }
  if (/[\u0000-\u0008\u000e-\u001f]/.test(text)) throw documentFailure('DOCUMENT_BINARY_TEXT', 'Tệp văn bản chứa dữ liệu nhị phân.');
  return text;
}

function officePackage(bytes, type) {
  if (bytes[0] !== 80 || bytes[1] !== 75 || bytes[2] !== 3 || bytes[3] !== 4) {
    throw documentFailure('DOCUMENT_SIGNATURE', 'Nội dung tệp không khớp định dạng Office.');
  }
  const patterns = {
    docx: /^(word\/document\.xml)$/,
    pptx: /^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/slide\d+\.xml)$/,
    xlsx: /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/
  };
  let total = 0, entries = 0;
  const files = unzipSync(bytes, { filter(entry) {
    if (++entries > 4096) throw documentFailure('DOCUMENT_TOO_COMPLEX', 'Gói Office chứa quá nhiều mục.');
    const keep = patterns[type].test(entry.name) || entry.name === 'docProps/core.xml' || entry.name === '[Content_Types].xml';
    if (keep) {
      total += entry.originalSize;
      if (entry.originalSize > 2_000_000 || total > 8_000_000) throw documentFailure('DOCUMENT_TOO_COMPLEX', 'Dữ liệu giải nén quá lớn.');
    }
    return keep;
  }});
  if (!Object.hasOwn(files, '[Content_Types].xml')) throw documentFailure('DOCUMENT_CORRUPT', 'Thiếu manifest Office.');

  return name => {
    if (!Object.hasOwn(files, name)) throw documentFailure('DOCUMENT_CORRUPT', 'Thiếu thành phần tài liệu.');
    const xml = decodeDocumentText(files[name]);
    if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) {
      throw documentFailure('DOCUMENT_CORRUPT', 'XML tài liệu không hợp lệ.');
    }
    return orderedXml.parse(xml);
  };
}

function mathText(node = []) {
  return node.map(item => {
    if (item['m:t']) return plain(item['m:t']);
    const fraction = item['m:f'];
    if (fraction) return '(' + mathText(at(fraction, 'm:num')) + ')/(' + mathText(at(fraction, 'm:den')) + ')';
    const powers = item['m:sSubSup'] ?? item['m:sSup'] ?? item['m:sSub'];
    if (powers) {
      const sub = at(powers, 'm:sub'), sup = at(powers, 'm:sup');
      return mathText(at(powers, 'm:e')) + (sub ? '_(' + mathText(sub) + ')' : '') +
        (sup ? '^(' + mathText(sup) + ')' : '');
    }
    if (item['m:rad']) {
      const root = item['m:rad'];
      const degree = mathText(at(root, 'm:deg'));
      return (degree ? 'root(' + degree + ', ' : '√(') + mathText(at(root, 'm:e')) + ')';
    }
    return Object.values(item).filter(Array.isArray).map(mathText).join('');
  }).join('');
}

function officeText(node = [], prefix) {
  return node.map(part => {
    if (part['m:oMath'] || part['m:oMathPara']) return mathText(part['m:oMath'] ?? part['m:oMathPara']);
    if (part[prefix + ':t']) return plain(part[prefix + ':t']);
    if (part[prefix + ':tab']) return '\t';
    if (part[prefix + ':br']) return '\n';
    return Object.entries(part).filter(([, value]) => Array.isArray(value)).map(([, value]) => officeText(value, prefix)).join('');
  }).join('');
}

function extractWord(xml) {
  const body = at(at(xml('word/document.xml'), 'w:document'), 'w:body');
  if (!body) throw documentFailure('DOCUMENT_CORRUPT', 'Thiếu nội dung Word.');
  const blocks = [];
  let section;
  body.forEach((node, index) => {
    const position = index + 1;
    if (node['w:p']) {
      const paragraph = node['w:p'];
      const properties = at(paragraph, 'w:pPr');
      const style = attrs(properties, 'w:pStyle')[0]?.['@_w:val'] ?? '';
      const heading = /^(heading|title)/i.test(style) || Boolean(at(properties, 'w:outlineLvl'));
      const text = officeText(paragraph, 'w');
      if (heading && text.trim()) section = text.trim().slice(0, 160);
      const numbered = Boolean(at(properties, 'w:numPr'));
      blocks.push({ text: numbered ? '• ' + text : text, kind: heading ? 'heading' : numbered ? 'list' : 'paragraph',
        location: { sectionTitle: section, blockNumber: position } });
    } else if (node['w:tbl']) {
      children(node['w:tbl'], 'w:tr').forEach((row, rowIndex) => {
        const text = children(row, 'w:tc').map(cell => children(cell, 'w:p').map(p => officeText(p, 'w')).join(' / ')).join('\t');
        blocks.push({ text, kind: 'table', location: { sectionTitle: section, blockNumber: position, rowNumber: rowIndex + 1 } });
      });
    }
  });
  return blocks;
}

function relationshipMap(xml, path, prefix, matcher) {
  return new Map(attrs(at(xml(path), 'Relationships'), 'Relationship').flatMap(rel => {
    const target = rel['@_Target'] ?? '';
    const relative = target.startsWith('/' + prefix + '/') ? target.slice(prefix.length + 2) : target;
    if (rel['@_TargetMode'] === 'External' || !matcher.test(relative)) return [];
    return [[rel['@_Id'], prefix + '/' + relative]];
  }));
}

function withOfficeParts(parts, read, warnings) {
  return parts.flatMap((part, index) => {
    try { return read(part, index); }
    catch (error) {
      if (error?.code === 'DOCUMENT_TOO_COMPLEX') throw error;
      warnings.push({ code: 'partial_extraction', part: index + 1 });
      return [];
    }
  });
}

function extractSlides(xml, warnings) {
  const manifest = at(xml('ppt/presentation.xml'), 'p:presentation');
  const relations = relationshipMap(xml, 'ppt/_rels/presentation.xml.rels', 'ppt', /^slides\/slide\d+\.xml$/);
  const slides = attrs(at(manifest, 'p:sldIdLst'), 'p:sldId');
  if (!slides.length) throw documentFailure('DOCUMENT_CORRUPT', 'Thiếu danh sách slide.');
  if (slides.length > 60) throw documentFailure('DOCUMENT_TOO_COMPLEX', 'PowerPoint tối đa 60 slide.');
  return withOfficeParts(slides, (slide, index) => {
    const tree = at(at(at(xml(relations.get(slide['@_r:id'])), 'p:sld'), 'p:cSld'), 'p:spTree');
    if (!tree) throw documentFailure('DOCUMENT_CORRUPT', 'Không đọc được slide.');
    const blocks = [];
    let section;
    function collect(nodes) {
      for (const node of nodes) {
        if (node['p:grpSp']) collect(node['p:grpSp']);
        const shape = node['p:sp'];
        if (shape) {
          const nvPr = at(at(shape, 'p:nvSpPr'), 'p:nvPr');
          const heading = ['title', 'ctrTitle'].includes(attrs(nvPr, 'p:ph')[0]?.['@_type']);
          for (const paragraph of children(at(shape, 'p:txBody'), 'a:p')) {
            const text = officeText(paragraph, 'a');
            if (heading && text.trim()) section = text.trim().slice(0, 160);
            blocks.push({ text, kind: heading ? 'heading' : 'paragraph', location: { slideNumber: index + 1, sectionTitle: section } });
          }
        }
        const table = at(at(at(node['p:graphicFrame'], 'a:graphic'), 'a:graphicData'), 'a:tbl');
        children(table, 'a:tr').forEach((row, rowIndex) => {
          const text = children(row, 'a:tc').map(cell => officeText(at(cell, 'a:txBody'), 'a')).join('\t');
          blocks.push({ text, kind: 'table', location: { slideNumber: index + 1, sectionTitle: section, rowNumber: rowIndex + 1 } });
        });
      }
    }
    collect(tree);
    return blocks;
  }, warnings);
}

function spreadsheetText(node = []) {
  return children(node, 't').map(plain).join('') + children(node, 'r').flatMap(run => children(run, 't')).map(plain).join('');
}

function extractWorkbook(xml, warnings) {
  const workbook = at(xml('xl/workbook.xml'), 'workbook');
  const sheets = attrs(at(workbook, 'sheets'), 'sheet');
  if (!sheets.length) throw documentFailure('DOCUMENT_CORRUPT', 'Thiếu danh sách sheet.');
  if (sheets.length > 30) throw documentFailure('DOCUMENT_TOO_COMPLEX', 'Excel tối đa 30 sheet.');
  const relations = relationshipMap(xml, 'xl/_rels/workbook.xml.rels', 'xl', /^worksheets\/sheet\d+\.xml$/);
  let strings = [];
  try { strings = children(at(xml('xl/sharedStrings.xml'), 'sst'), 'si').map(spreadsheetText); }
  catch (error) {
    if (error.message !== 'Thiếu thành phần tài liệu.') warnings.push({ code: 'partial_shared_strings' });
  }
  return withOfficeParts(sheets, sheet => {
    const data = at(at(xml(relations.get(sheet['@_r:id'])), 'worksheet'), 'sheetData');
    if (!data) throw documentFailure('DOCUMENT_CORRUPT', 'Không đọc được sheet.');
    return (data ?? []).flatMap((item, index) => {
      if (!item.row) return [];
      const rowNumber = Number(item[':@']?.['@_r']) || index + 1;
      const content = item.row.flatMap(cell => {
        if (!cell.c) return [];
        const a = cell[':@'] ?? {};
        const raw = plain(at(cell.c, 'v')), formula = plain(at(cell.c, 'f'));
        const value = a['@_t'] === 's' ? strings[Number(raw)] ?? '' :
          a['@_t'] === 'inlineStr' ? spreadsheetText(at(cell.c, 'is')) : raw;
        const display = formula ? '=' + formula + (value ? ' (' + value + ')' : '') : value;
        return display ? [(a['@_r'] ? a['@_r'] + ': ' : '') + display] : [];
      });
      return [{ text: content.join('\t'), kind: 'table', location: { sheetName: sheet['@_name'], rowNumber } }];
    });
  }, warnings);
}

function csvBlocks(text) {
  const result = [];
  let quoted = false, closed = false, fieldStart = true, start = 0;
  for (let i = 0; i <= text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === undefined) throw documentFailure('DOCUMENT_CORRUPT', 'CSV có trường trích dẫn chưa đóng.');
      if (char !== '"') continue;
      if (text[i + 1] === '"') i++;
      else { quoted = false; closed = true; }
      continue;
    }
    if (char === undefined || char === '\n') {
      result.push({ text: text.slice(start, i), kind: 'table', location: { rowNumber: result.length + 1 } });
      start = i + 1;
      fieldStart = true;
      closed = false;
    } else if (char === ',' || char === ';' || char === '\t') {
      fieldStart = true;
      closed = false;
    } else if (char === '"' && fieldStart) {
      quoted = true;
      fieldStart = false;
    } else if (char === '"' || (closed && char !== ' ')) {
      throw documentFailure('DOCUMENT_CORRUPT', 'CSV có định dạng dấu ngoặc kép không hợp lệ.');
    } else {
      fieldStart = false;
    }
  }
  return result;
}

export async function extractStructuredDocument({ name, bytes, mime }) {
  const type = documentExtension(name);
  if (!Object.hasOwn(documentTypes, type) || documentTypes[type] !== mime) {
    throw documentFailure('DOCUMENT_MIME_MISMATCH', 'Loại tệp trong kho không khớp nội dung đã khai báo.');
  }
  if (!(bytes instanceof Uint8Array) || !bytes.length) throw documentFailure('DOCUMENT_EMPTY', 'Tệp trống.');
  if (bytes.length > documentMaxBytes) throw documentFailure('DOCUMENT_TOO_LARGE', 'Tệp vượt 2 MiB.');

  let blocks, title = name.slice(0, -(type.length + 1));
  const warnings = [];
  try {
    if (type === 'pdf') {
      if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') throw documentFailure('DOCUMENT_SIGNATURE', 'Tệp không có chữ ký PDF.');
      const pdf = await getDocumentProxy(bytes, { maxImageSize: 1000000, isEvalSupported: false, useSystemFonts: false });
      try {
        if (pdf.numPages > 30) throw documentFailure('DOCUMENT_TOO_COMPLEX', 'PDF tối đa 30 trang.');
        const metadata = await pdf.getMetadata().catch(() => null);
        title = metadata?.info?.Title?.trim() || title;
        blocks = [];
        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
          try {
            const page = await pdf.getPage(pageNumber);
            const data = await page.getTextContent();
            const text = data.items.map(item => typeof item.str === 'string' ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('');
            if (text.trim()) blocks.push({ text, kind: 'page', location: { pageNumber } });
            else warnings.push({ code: 'page_requires_ocr', part: pageNumber });
          } catch {
            warnings.push({ code: 'partial_extraction', part: pageNumber });
          }
        }
        if (!blocks.length && warnings.some(w => w.code === 'page_requires_ocr')) {
          throw documentFailure('DOCUMENT_REQUIRES_OCR', 'PDF không có chữ có thể trích xuất. Tài liệu cần OCR.');
        }
      } finally { await pdf.loadingTask.destroy(); }
    } else if (type === 'txt' || type === 'csv') {
      const text = decodeDocumentText(bytes).replace(/\r\n?/g, '\n');
      blocks = type === 'csv' ? csvBlocks(text) : text.split(/\n\s*\n/).map((part, index) => ({
        text: part, kind: 'paragraph', location: { blockNumber: index + 1 }
      }));
    } else {
      const xml = officePackage(bytes, type);
      try { title = plain(at(at(xml('docProps/core.xml'), 'cp:coreProperties'), 'dc:title')).trim() || title; }
      catch { /* Core properties are optional. */ }
      blocks = type === 'docx' ? extractWord(xml) : type === 'pptx' ? extractSlides(xml, warnings) : extractWorkbook(xml, warnings);
    }
  } catch (error) {
    if (error instanceof GameError) throw error;
    throw documentFailure('DOCUMENT_CORRUPT', 'Không đọc được tệp. Tệp có thể hỏng hoặc được bảo vệ.');
  }
  if (!blocks.some(block => /[\p{L}\p{N}\p{S}]/u.test(block.text))) {
    if (warnings.some(w => w.code.startsWith('partial'))) throw documentFailure('DOCUMENT_CORRUPT', 'Không đọc được nội dung tài liệu.');
    throw documentFailure('DOCUMENT_EMPTY', 'Tài liệu không có nội dung có thể trích xuất.');
  }
  return { title: title.slice(0, 180), format: type, original: { name, mime, size: bytes.length }, blocks, warnings };
}
