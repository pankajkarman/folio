// Excel 97–2003 workbook stream inside a Compound File Binary container.
function xlsWorkbookStream(bytes) {
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = 0xfffffffe, free = 0xffffffff;
  if (bytes.length < 512 || header.getUint32(0, true) !== 0xe011cfd0 || header.getUint32(4, true) !== 0xe11ab1a1 ||
      header.getUint16(28, true) !== 0xfffe) throw new Error('Invalid Excel binary container.');
  const shift = header.getUint16(30, true);
  if ((shift !== 9 && shift !== 12) || header.getUint16(32, true) !== 6) throw new Error('Unsupported Excel sector size.');
  const sectorSize = 1 << shift;
  const sectorCount = Math.floor(bytes.length / sectorSize) - 1;
  const sector = id => {
    if (id >= sectorCount) throw new Error('Invalid Excel sector address.');
    const start = (id + 1) * sectorSize;
    return bytes.subarray(start, start + sectorSize);
  };
  const sectorEntries = chunk => {
    const data = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    return Array.from({length: chunk.length / 4}, (_, index) => data.getUint32(index * 4, true));
  };
  const fatSectors = Array.from({length: 109}, (_, index) => header.getUint32(76 + index * 4, true)).filter(id => id !== free);
  const difatCount = header.getUint32(72, true);
  const fatCount = header.getUint32(44, true);
  if (difatCount > sectorCount || fatCount > sectorCount) throw new Error('Invalid Excel allocation table.');
  let difat = header.getUint32(68, true);
  const seenDifat = new Set();
  for (let i = 0; i < difatCount; i++) {
    if (seenDifat.has(difat)) throw new Error('Cyclic Excel allocation table.');
    seenDifat.add(difat);
    const entries = sectorEntries(sector(difat));
    difat = entries.pop();
    for (const id of entries) if (id !== free) fatSectors.push(id);
  }
  const fat = fatSectors.slice(0, fatCount).flatMap(id => sectorEntries(sector(id)));
  if (fatSectors.length < fatCount) throw new Error('Incomplete Excel allocation table.');
  const readChain = (first, allocation, readSector, streamSize) => {
    const chunks = [];
    const seen = new Set();
    let length = 0;
    for (let id = first; id !== end && (streamSize === undefined || length < streamSize); id = allocation[id]) {
      if (!Number.isInteger(id) || id >= allocation.length || seen.has(id)) throw new Error('Invalid Excel workbook sector chain.');
      seen.add(id);
      const chunk = readSector(id);
      chunks.push(chunk);
      length += chunk.length;
      if (length > statementWorkbookLimit) throw new Error('The Excel workbook stream is too large.');
    }
    const size = streamSize ?? length;
    if (size > length) throw new Error('Incomplete Excel workbook stream.');
    const data = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      data.set(chunk.subarray(0, size - offset), offset);
      offset += Math.min(chunk.length, size - offset);
    }
    return data;
  };
  const directory = readChain(header.getUint32(48, true), fat, sector);
  const decoder = new TextDecoder('utf-16le');
  let root, workbook;
  for (let offset = 0; offset + 128 <= directory.length; offset += 128) {
    const entry = new DataView(directory.buffer, offset, 128);
    const nameBytes = entry.getUint16(64, true);
    const type = entry.getUint8(66);
    if (!type || nameBytes < 2 || nameBytes > 64 || nameBytes % 2) continue;
    const name = decoder.decode(directory.subarray(offset, offset + nameBytes - 2));
    const stream = {first: entry.getUint32(116, true), size: entry.getUint32(120, true)};
    if (type === 5) root = stream;
    if (type === 2 && /^(Workbook|Book)$/i.test(name)) workbook = stream;
  }
  if (!workbook || !root) throw new Error('The XLS file has no workbook stream or is password protected.');
  if (workbook.size >= header.getUint32(56, true)) return readChain(workbook.first, fat, sector, workbook.size);
  const miniFat = sectorEntries(readChain(header.getUint32(60, true), fat, sector, header.getUint32(64, true) * sectorSize));
  const miniStream = readChain(root.first, fat, sector, root.size);
  return readChain(workbook.first, miniFat, id => {
    if ((id + 1) * 64 > miniStream.length) throw new Error('Invalid Excel mini-sector address.');
    return miniStream.subarray(id * 64, (id + 1) * 64);
  }, workbook.size);
}

function xlsSharedStrings(chunks) {
  let part = 0, offset = 8;
  const count = new DataView(chunks[0].buffer, chunks[0].byteOffset, chunks[0].length).getUint32(4, true);
  if (count > 1000000) throw new Error('The Excel shared string table is too large.');
  const nextChunk = () => {
    part++;
    offset = 0;
    if (part >= chunks.length || !chunks[part].length) throw new Error('Truncated Excel string table.');
  };
  const byte = () => {
    if (offset === chunks[part].length) nextChunk();
    return chunks[part][offset++];
  };
  const word = () => byte() + byte() * 256;
  const dword = () => word() + word() * 65536;
  const strings = [];
  for (let index = 0; index < count; index++) {
    const length = word();
    const flags = byte();
    const formatting = flags & 8 ? word() * 4 : 0;
    const phonetics = flags & 4 ? dword() : 0;
    let wide = flags & 1;
    let text = '';
    for (let character = 0; character < length; character++) {
      if (offset === chunks[part].length) { nextChunk(); wide = byte() & 1; }
      if (wide && offset + 2 > chunks[part].length) throw new Error('Invalid Excel Unicode string continuation.');
      text += String.fromCharCode(wide ? word() : byte());
    }
    for (let extra = 0; extra < formatting + phonetics; extra++) byte();
    strings.push(text);
  }
  return strings;
}

function readBiffWorkbook(bytes) {
  const stream = xlsWorkbookStream(bytes);
  const view = new DataView(stream.buffer, stream.byteOffset, stream.length);
  const records = function* (first) {
    let offset = first;
    while (offset + 4 <= stream.length) {
      const id = view.getUint16(offset, true), length = view.getUint16(offset + 2, true);
      const start = offset + 4;
      offset = start + length;
      if (offset > stream.length) throw new Error('Truncated XLS record.');
      const data = new DataView(stream.buffer, stream.byteOffset + start, length);
      yield {id, data, bytes: stream.subarray(start, offset)};
      if (id === 0x000a) return;
    }
  };
  if (stream.length < 8 || view.getUint16(0, true) !== 0x0809 || view.getUint16(4, true) !== 0x0600) {
    throw new Error('This XLS version is unsupported. Use an Excel 97–2003 workbook or XLSX.');
  }
  const offsets = [], sheetNames = [];
  const stringChunks = [];
  let accumulating = false, date1904 = false;
  for (const record of records(0)) {
    const {id, data} = record;
    if (id === 0x002f) throw new Error('Password-protected XLS files are unsupported.');
    if (id === 0x0085 && data.getUint8(5) === 0) {
      offsets.push(data.getUint32(0, true));
      const length = data.getUint8(6), wide = data.getUint8(7) & 1;
      let name = '';
      for (let index = 0; index < length; index++) {
        const at = 8 + index * (wide ? 2 : 1);
        name += String.fromCharCode(wide ? data.getUint16(at, true) : data.getUint8(at));
      }
      sheetNames.push(name);
    }
    if (id === 0x0022) date1904 = data.getUint16(0, true) !== 0;
    accumulating = id === 0x00fc || (id === 0x003c && accumulating);
    if (accumulating) stringChunks.push(record.bytes);
  }
  const strings = stringChunks.length ? xlsSharedStrings(stringChunks) : [];
  const floatBuffer = new DataView(new ArrayBuffer(8));
  const rk = value => {
    floatBuffer.setUint32(4, value & 0xfffffffc, true);
    const number = value & 2 ? value >> 2 : floatBuffer.getFloat64(0, true);
    return value & 1 ? number / 100 : number;
  };
  const readLabel = (data, offset) => {
    const count = data.getUint16(offset, true);
    const wide = data.getUint8(offset + 2) & 1;
    let text = '';
    for (let index = 0; index < count; index++) {
      const at = offset + 3 + index * (wide ? 2 : 1);
      text += String.fromCharCode(wide ? data.getUint16(at, true) : data.getUint8(at));
    }
    return text;
  };
  const sheets = offsets.map(first => {
    if (first + 4 > stream.length || view.getUint16(first, true) !== 0x0809) throw new Error('Invalid XLS worksheet offset.');
    const rows = [];
    const put = (row, col, value) => {
      if (col < 128 && value !== undefined) (rows[row] || (rows[row] = []))[col] = value;
    };
    for (const {id, data} of records(first)) {
      if (![0x00fd, 0x0203, 0x027e, 0x00bd, 0x0204, 0x00d6, 0x0006].includes(id)) continue;
      const row = data.getUint16(0, true), col = data.getUint16(2, true);
      if (id === 0x00fd) put(row, col, strings[data.getUint32(6, true)]);
      else if (id === 0x0203) put(row, col, data.getFloat64(6, true));
      else if (id === 0x027e) put(row, col, rk(data.getInt32(6, true)));
      else if (id === 0x00bd) {
        for (let local = 4, column = col; local + 6 <= data.byteLength - 2; local += 6, column++) {
          put(row, column, rk(data.getInt32(local + 2, true)));
        }
      } else if (id === 0x0204 || id === 0x00d6) put(row, col, readLabel(data, 6));
      else if (data.getUint16(12, true) !== 0xffff) put(row, col, data.getFloat64(6, true));
    }
    return rows.filter(Boolean);
  });
  return {sheets, sheetNames, date1904};
}
