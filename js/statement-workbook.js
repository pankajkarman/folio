const statementWorkbookLimit = 64 * 1024 * 1024;

function statementXml(text) {
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(text)) throw new Error('Unsupported XML declaration in the workbook.');
  const document = new DOMParser().parseFromString(text, 'application/xml');
  if (document.getElementsByTagNameNS('*', 'parsererror').length) throw new Error('Invalid XML inside the workbook.');
  return document;
}

const workbookElements = (node, name) => Array.from(node.getElementsByTagNameNS('*', name));
const workbookAttribute = (node, name) => Array.from(node.attributes).find(attribute => attribute.localName === name)?.value;
const workbookChild = (node, name) => Array.from(node.children).find(child => child.localName === name);

function workbookZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const read16 = offset => view.getUint16(offset, true);
  const read32 = offset => view.getUint32(offset, true);
  let end = bytes.length - 22;
  const first = Math.max(0, end - 65535);
  while (end >= first && !(read32(end) === 0x06054b50 && end + 22 + read16(end + 20) === bytes.length)) end--;
  if (end < first || read16(end + 4) || read16(end + 6)) throw new Error('Invalid or split Excel ZIP archive.');
  const count = read16(end + 10);
  let offset = read32(end + 16);
  if (count > 4096 || offset + read32(end + 12) > end) throw new Error('Unsupported Excel ZIP directory.');
  const entries = new Map();
  const decoder = new TextDecoder();
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || read32(offset) !== 0x02014b50) throw new Error('Invalid Excel ZIP entry.');
    const length = read16(offset + 28), start = offset + 46;
    const name = decoder.decode(bytes.subarray(start, start + length));
    entries.set(name, {flags: read16(offset + 8), method: read16(offset + 10), packed: read32(offset + 20),
      size: read32(offset + 24), local: read32(offset + 42)});
    offset = start + length + read16(offset + 30) + read16(offset + 32);
    if (offset > end) throw new Error('Truncated Excel ZIP directory.');
  }
  let remaining = statementWorkbookLimit;
  const read = async name => {
    const entry = entries.get(name);
    if (!entry) throw new Error('A required Excel workbook part is missing.');
    const {local, packed, size, method, flags} = entry;
    if ((flags & 1) || size > remaining || local + 30 > end || read32(local) !== 0x04034b50) {
      throw new Error('The Excel entry is encrypted, too large, or damaged.');
    }
    const start = local + 30 + read16(local + 26) + read16(local + 28);
    if (start + packed > end) throw new Error('Truncated Excel workbook entry.');
    remaining -= size;
    const input = bytes.subarray(start, start + packed);
    if (method === 0 && size === packed) return decoder.decode(input);
    if (method !== 8) throw new Error('Unsupported Excel ZIP compression.');
    let decompressor;
    try { decompressor = new DecompressionStream('deflate-raw'); }
    catch { throw new Error('This browser cannot decompress XLSX files. Open Folio in an up-to-date browser.'); }
    const reader = new Blob([input]).stream().pipeThrough(decompressor).getReader();
    const output = new Uint8Array(size);
    let written = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if (written + value.length > size) {
        await reader.cancel();
        throw new Error('Invalid expanded Excel entry size.');
      }
      output.set(value, written);
      written += value.length;
    }
    if (written !== size) throw new Error('Truncated Excel workbook entry.');
    return decoder.decode(output);
  };
  return {has: name => entries.has(name), read};
}

function workbookPart(from, target) {
  const parts = target.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

async function readOpenXmlWorkbook(bytes) {
  const zip = workbookZip(bytes);
  const readXml = async name => statementXml(await zip.read(name));
  const localRelationships = document => workbookElements(document, 'Relationship')
    .filter(element => element.getAttribute('TargetMode') !== 'External' && element.hasAttribute('Target'));
  const rootRels = zip.has('_rels/.rels') ? localRelationships(await readXml('_rels/.rels')) : [];
  const workbookRel = rootRels.find(element => element.getAttribute('Type')?.endsWith('/officeDocument'));
  const path = workbookRel ? workbookPart('', workbookRel.getAttribute('Target')) : 'xl/workbook.xml';
  const workbook = await readXml(path);
  if (workbook.documentElement.localName !== 'workbook') throw new Error('The file does not contain an Excel workbook.');
  const relPath = path.replace(/(^|\/)([^/]+)$/, '$1_rels/$2.rels');
  const rels = localRelationships(await readXml(relPath));
  const byId = new Map(rels.map(element => [element.getAttribute('Id'), element]));
  const richText = node => Array.from(node?.children || []).map(child => child.localName === 't' ? child.textContent
    : child.localName === 'r' ? workbookChild(child, 't')?.textContent || '' : '').join('');
  const stringsRel = rels.find(element => element.getAttribute('Type')?.endsWith('/sharedStrings'));
  const strings = stringsRel ? workbookElements(await readXml(workbookPart(path, stringsRel.getAttribute('Target'))), 'si').map(richText) : [];
  const date1904 = /^(1|true)$/i.test(workbookElements(workbook, 'workbookPr')[0]?.getAttribute('date1904') || '');
  const sheets = [], sheetNames = [];
  for (const sheet of workbookElements(workbook, 'sheet')) {
    const rel = byId.get(workbookAttribute(sheet, 'id'));
    if (!rel?.getAttribute('Type')?.endsWith('/worksheet')) continue;
    const doc = await readXml(workbookPart(path, rel.getAttribute('Target')));
    const sheetData = workbookChild(doc.documentElement, 'sheetData');
    if (!sheetData) continue;
    const sourceRows = workbookElements(sheetData, 'row');
    if (sourceRows.length > 100000) throw new Error('An Excel worksheet exceeds the import row limit.');
    const rows = sourceRows.map(element => {
      const row = [];
      let nextColumn = 0;
      for (const cell of Array.from(element.children).filter(child => child.localName === 'c')) {
        const letters = cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0];
        const column = letters ? Array.from(letters).reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1 : nextColumn;
        nextColumn = column + 1;
        if (column >= 128) continue;
        const type = cell.getAttribute('t');
        const value = workbookChild(cell, 'v')?.textContent;
        if (type === 'inlineStr') row[column] = richText(workbookChild(cell, 'is'));
        else if (value != null && type !== 'e') {
          row[column] = type === 's' ? strings[Number(value)] ?? '' : !type || type === 'n' ? Number(value) : value;
        }
      }
      return row;
    });
    sheets.push(rows);
    sheetNames.push(sheet.getAttribute('name') || '');
  }
  return {sheets, sheetNames, date1904};
}

function readTextWorkbook(text) {
  if (/<(?:[\w.-]+:)?Workbook[\s>]/i.test(text) && /urn:schemas-microsoft-com:office:spreadsheet/i.test(text)) {
    const doc = statementXml(text);
    if (doc.documentElement.localName !== 'Workbook') throw new Error('Invalid Excel XML workbook.');
    const worksheets = workbookElements(doc, 'Worksheet');
    const sheets = worksheets.map(sheet => workbookElements(sheet, 'Row').map(element => {
      const row = [];
      let column = 0;
      for (const cell of Array.from(element.children).filter(child => child.localName === 'Cell')) {
        const index = Number(workbookAttribute(cell, 'Index'));
        if (index > 0) column = index - 1;
        const data = workbookChild(cell, 'Data');
        if (data && column < 128) row[column] = workbookAttribute(data, 'Type') === 'Number' ? Number(data.textContent) : data.textContent;
        column++;
      }
      return row;
    }));
    return {sheets, sheetNames: worksheets.map(sheet => workbookAttribute(sheet, 'Name') || ''),
      date1904: workbookElements(doc, 'Date1904').length > 0};
  }
  if (/<table[\s>]/i.test(text)) {
    const template = document.createElement('template');
    template.innerHTML = text;
    const sheets = Array.from(template.content.querySelectorAll('table')).map(table => Array.from(table.rows)
      .map(row => Array.from(row.cells, cell => cell.textContent.trim())));
    return {sheets, date1904: false};
  }
  throw new Error('The file is not a supported Excel workbook.');
}

async function readStatementWorkbook(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readOpenXmlWorkbook(bytes);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) return readBiffWorkbook(bytes);
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return readTextWorkbook(new TextDecoder(encoding).decode(bytes));
}
