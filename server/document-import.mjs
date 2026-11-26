import { unzipSync, strFromU8 } from 'fflate';
import { XMLParser } from 'fast-xml-parser';
import { getDocumentProxy, extractText } from 'unpdf';

const parser=new XMLParser({ignoreAttributes:false,parseTagValue:false,processEntities:false,ignoreDeclaration:true});
const allText=value=>typeof value==='string'||typeof value==='number'?String(value):Array.isArray(value)?value.map(allText).join(' '):value&&typeof value==='object'?Object.entries(value).filter(([k])=>!k.startsWith('@_')).map(([,v])=>allText(v)).join(' '):'';
export async function extractDocument(file){
 if(!file||typeof file.name!=='string'||typeof file.base64!=='string'||file.base64.length>2800000)throw new Error('Tệp tối đa 2 MB.');
 const bytes=Uint8Array.from(atob(file.base64),c=>c.charCodeAt(0));if(bytes.length>2*1024*1024)throw new Error('Tệp tối đa 2 MB.');
 const ext=file.name.toLowerCase().split('.').pop();let content='';
 if(['txt','csv'].includes(ext))content=new TextDecoder().decode(bytes);
 else if(ext==='pdf'){
  const pdf=await getDocumentProxy(bytes,{maxImageSize:1000000,isEvalSupported:false,useSystemFonts:false});
  try{if(pdf.numPages>10)throw new Error('PDF tối đa 10 trang.');content=(await extractText(pdf,{mergePages:true})).text;}finally{await pdf.destroy();}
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
