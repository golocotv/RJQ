/* Reader for RJQ's stored-MP3 ZIP packages. No external libraries or network calls. */
(function (root) {
  'use strict';
  const MiB = 1024 * 1024;
  const LIMIT = 500 * MiB;
  const MAX_ENTRIES = 100;
  const MANIFEST = 'rjq-manifest.json';
  const bad = (message) => { throw new Error(message); };
  const decode = (bytes) => new TextDecoder('utf-8', {fatal: true}).decode(bytes);
  const safeName = (name) => name && !name.startsWith('/') && !name.includes('\\') &&
    !name.includes('\0') && name.split('/').every(p => p && p !== '.' && p !== '..');
  async function view(blob, start, length) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || start < 0 ||
        length < 0 || start + length > blob.size) bad('El ZIP contiene una referencia inválida.');
    return new DataView(await blob.slice(start, start + length).arrayBuffer());
  }
  const str = (v, offset, size) => decode(new Uint8Array(v.buffer, v.byteOffset + offset, size));
  async function readDirectory(file) {
    if (file.size < 22 || file.size > LIMIT) bad('El paquete ZIP está vacío o excede el límite de 500 MB.');
    const tailLength = Math.min(file.size, 65557);
    const tail = await view(file, file.size - tailLength, tailLength);
    let end = -1;
    for (let i = tail.byteLength - 22; i >= 0; i--) {
      if (tail.getUint32(i, true) === 0x06054b50 &&
          i + 22 + tail.getUint16(i + 20, true) === tail.byteLength) { end = i; break; }
    }
    if (end < 0) bad('El archivo no es un ZIP válido o está incompleto.');
    const count = tail.getUint16(end + 10, true);
    const size = tail.getUint32(end + 12, true), offset = tail.getUint32(end + 16, true);
    const eocd = file.size - tailLength + end;
    if (tail.getUint16(end + 4, true) || tail.getUint16(end + 6, true) ||
        tail.getUint16(end + 8, true) !== count || !count || count > MAX_ENTRIES ||
        size > MiB || offset + size !== eocd)
      bad('El formato del ZIP no es compatible con los paquetes RJQ.');
    const cd = await view(file, offset, size);
    const entries = new Map();
    let cursor = 0;
    for (let n = 0; n < count; n++) {
      if (cursor + 46 > size || cd.getUint32(cursor, true) !== 0x02014b50)
        bad('El directorio del ZIP está dañado.');
      const flags = cd.getUint16(cursor+8, true), method = cd.getUint16(cursor+10, true);
      const packed = cd.getUint32(cursor+20, true), unpacked = cd.getUint32(cursor+24, true);
      const nameLength = cd.getUint16(cursor+28, true), extra = cd.getUint16(cursor+30, true);
      const comment = cd.getUint16(cursor+32, true), disk = cd.getUint16(cursor+34, true);
      const local = cd.getUint32(cursor+42, true), next = cursor + 46 + nameLength + extra + comment;
      if (next > size || disk || (flags & 1) || method !== 0 || packed !== unpacked ||
          local + 30 > offset || unpacked > LIMIT)
        bad('Este importador admite solamente el ZIP oficial RJQ sin compresión adicional.');
      const name = str(cd, cursor+46, nameLength);
      if (!safeName(name) || entries.has(name)) bad('El ZIP contiene un nombre de archivo inválido o repetido.');
      entries.set(name, {name,local,size:unpacked,flags,dirOffset:offset});
      cursor = next;
    }
    if (cursor !== size) bad('El directorio del ZIP contiene datos no reconocidos.');
    return entries;
  }
  async function readEntry(file, entry, mime) {
    const h = await view(file, entry.local, 30);
    if (h.getUint32(0, true) !== 0x04034b50 || h.getUint16(8, true) !== 0 ||
        h.getUint16(6, true) !== entry.flags) bad('El contenido de una pista está dañado.');
    const nl = h.getUint16(26, true), xl = h.getUint16(28,true);
    const nv = await view(file, entry.local + 30, nl);
    if (str(nv,0,nl) !== entry.name) bad('El ZIP tiene nombres internos inconsistentes.');
    const start = entry.local + 30 + nl + xl;
    if (start + entry.size > entry.dirOffset) bad('Una pista excede los límites del paquete.');
    const blob = file.slice(start,start + entry.size,mime || 'application/octet-stream');
    if (blob.size !== entry.size) bad('Una pista del ZIP está incompleta.');
    return blob;
  }
  async function sha256(blob) {
    if (!root.crypto || !root.crypto.subtle) bad('Abrí RJQ desde HTTPS para verificar las pistas.');
    const hash = await root.crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  }
  async function inspect(file,songs) {
    const entries = await readDirectory(file), manifestEntry = entries.get(MANIFEST);
    if (!manifestEntry || manifestEntry.size > 256 * 1024) bad('No se encontró el manifiesto del paquete RJQ.');
    let m;
    try {m=JSON.parse(await (await readEntry(file,manifestEntry,'application/json')).text())}
    catch(e) {bad('El manifiesto RJQ no es válido.')}
    if (m.schema !== 'rjq-rehearsal-audio' || m.schemaVersion !== 1 ||
        m.scriptVersion !== '2.0' || typeof m.packageVersion !== 'string' ||
        !/^\d+(\.\d+){1,3}$/.test(m.packageVersion) ||
        !Array.isArray(m.tracks) || !m.tracks.length ||
        m.tracks.length > songs.length*2 || entries.size !== m.tracks.length+1)
      bad('Esta versión del paquete no es compatible con el libreto o está incompleta.');
    const byId = new Map(songs.map(s=>[s.id,s])), keys=new Set(), paths=new Set();
    for (const t of m.tracks) {
      const song = byId.get(t.songId), key = t.songId+'|'+t.mode;
      if (!song || song.number !== t.songNumber || !['original','karaoke'].includes(t.mode) ||
          typeof t.filename !== 'string' || !safeName(t.filename) || t.filename.includes('/') ||
          !/\.mp3$/i.test(t.filename) || t.path !== t.mode+'/'+t.filename ||
          !entries.has(t.path) || !Number.isSafeInteger(t.bytes) || t.bytes<=0 ||
          t.bytes !== entries.get(t.path).size || !/^[a-f0-9]{64}$/.test(t.sha256) ||
          keys.has(key) || paths.has(t.path))
        bad('El paquete tiene una pista desconocida, repetida o incompleta.');
      keys.add(key); paths.add(t.path);
    }
    return {version:m.packageVersion,tracks:m.tracks,
      async readTrack(t) {
        if (!paths.has(t.path)) bad('Pista fuera del paquete.');
        const blob = await readEntry(file,entries.get(t.path),'audio/mpeg');
        if (await sha256(blob) !== t.sha256) bad('No se pudo verificar «'+t.filename+'». Volvé a descargar el ZIP.');
        return blob;
      }};
  }
  root.RJQPackage = Object.freeze({inspect,sha256});
})(globalThis);
