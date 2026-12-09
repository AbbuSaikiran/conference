const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

function readRequestBuffer(req, maxBytes = MAX_UPLOAD_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Payload too large (max 10 MB)'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function parseMultipart(buffer, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType || '');
  if (!match) {
    throw Object.assign(new Error('Missing multipart boundary'), { status: 400 });
  }
  const boundary = match[1] || match[2];
  const boundaryBuf = Buffer.from(`--${boundary}`);
  const fields = {};
  const files = {};

  let start = buffer.indexOf(boundaryBuf);
  if (start === -1) {
    throw Object.assign(new Error('Invalid multipart body'), { status: 400 });
  }

  while (start !== -1) {
    start += boundaryBuf.length;
    // Check closing boundary "--"
    if (buffer[start] === 45 && buffer[start + 1] === 45) break;
    // Skip CRLF after boundary
    if (buffer[start] === 13 && buffer[start + 1] === 10) start += 2;

    const next = buffer.indexOf(boundaryBuf, start);
    if (next === -1) break;

    const part = buffer.subarray(start, next - 2); // strip trailing CRLF before boundary
    const headerEnd = part.indexOf(Buffer.from('\r\n\r\n'));
    if (headerEnd === -1) {
      start = next;
      continue;
    }

    const headerStr = part.subarray(0, headerEnd).toString('utf8');
    const bodyBuf = part.subarray(headerEnd + 4);

    const nameMatch = /name="([^"]+)"/i.exec(headerStr);
    const filenameMatch = /filename="([^"]*)"/i.exec(headerStr);
    const typeMatch = /Content-Type:\s*([^\r\n]+)/i.exec(headerStr);

    if (nameMatch) {
      const fieldName = nameMatch[1];
      if (filenameMatch) {
        files[fieldName] = {
          filename: filenameMatch[1],
          contentType: typeMatch ? typeMatch[1].trim() : 'application/octet-stream',
          data: bodyBuf
        };
      } else {
        fields[fieldName] = bodyBuf.toString('utf8');
      }
    }

    start = next;
  }

  return { fields, files };
}

module.exports = {
  MAX_UPLOAD_BYTES,
  readRequestBuffer,
  parseMultipart
};
