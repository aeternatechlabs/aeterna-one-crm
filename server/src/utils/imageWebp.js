const { spawn } = require('child_process');
const { verifyFileMagicBytes } = require('../modules/vault/fileValidation');

const ALLOWED_AVATAR_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB

const PYTHON_WEBP_SCRIPT = `
import sys, io, json
from PIL import Image, ImageOps

raw = sys.stdin.buffer.read()
img = Image.open(io.BytesIO(raw))
img = ImageOps.exif_transpose(img)
if img.mode in ('RGBA', 'LA') or (img.mode == 'P' and 'transparency' in img.info):
    img = img.convert('RGBA')
else:
    img = img.convert('RGB')
img.thumbnail((512, 512), Image.Resampling.LANCZOS)
out = io.BytesIO()
img.save(out, format='WEBP', quality=80, method=6)
data = out.getvalue()
meta = json.dumps({"width": img.width, "height": img.height}).encode('utf-8')
sys.stdout.buffer.write(meta + b"\\n" + data)
`;

function parseMultipartSingleFile(req, maxBytes = MAX_AVATAR_BYTES) {
  return new Promise((resolve, reject) => {
    const contentType = req.headers['content-type'] || '';
    const match = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
    if (!match) {
      return reject(Object.assign(new Error('Invalid multipart/form-data boundary'), { statusCode: 400 }));
    }
    const boundary = `--${match[1] || match[2]}`;
    const chunks = [];
    let total = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes + 16384) {
        aborted = true;
        return reject(Object.assign(new Error('Image file exceeds maximum 5MB limit'), { statusCode: 413 }));
      }
      chunks.push(chunk);
    });

    req.on('error', (err) => {
      if (!aborted) reject(err);
    });

    req.on('end', () => {
      if (aborted) return;
      const body = Buffer.concat(chunks);
      const boundaryBuf = Buffer.from(boundary);
      const start = body.indexOf(boundaryBuf);
      if (start === -1) {
        return reject(Object.assign(new Error('Malformed multipart payload'), { statusCode: 400 }));
      }

      let pos = start + boundaryBuf.length;
      while (pos < body.length) {
        if (body.slice(pos, pos + 2).toString() === '--') break;
        if (body.slice(pos, pos + 2).toString() === '\r\n') pos += 2;

        const headerEnd = body.indexOf(Buffer.from('\r\n\r\n'), pos);
        if (headerEnd === -1) break;

        const headerStr = body.slice(pos, headerEnd).toString('utf8');
        const nextBoundary = body.indexOf(boundaryBuf, headerEnd + 4);
        if (nextBoundary === -1) break;

        const dataStart = headerEnd + 4;
        const dataEnd = nextBoundary - 2; // strip trailing \r\n
        const filenameMatch = headerStr.match(/filename="([^"]*)"/i);
        const typeMatch = headerStr.match(/content-type:\s*([^\r\n;]+)/i);

        if (filenameMatch) {
          const fileBuffer = body.slice(dataStart, dataEnd);
          if (fileBuffer.length > maxBytes) {
            return reject(Object.assign(new Error('Image file exceeds maximum 5MB limit'), { statusCode: 413 }));
          }
          return resolve({
            buffer: fileBuffer,
            originalName: filenameMatch[1] || 'avatar',
            mimeType: (typeMatch ? typeMatch[1] : '').trim().toLowerCase(),
          });
        }

        pos = nextBoundary + boundaryBuf.length;
      }

      return reject(Object.assign(new Error('No image file found in upload payload'), { statusCode: 400 }));
    });
  });
}

function runPythonWebpConverter(inputBuffer) {
  const candidates = process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python'];

  const trySpawn = (cmdIndex) =>
    new Promise((resolve, reject) => {
      const cmd = candidates[cmdIndex];
      const child = spawn(cmd, ['-c', PYTHON_WEBP_SCRIPT], { stdio: ['pipe', 'pipe', 'pipe'] });
      const stdoutChunks = [];
      const stderrChunks = [];

      child.stdout.on('data', (d) => stdoutChunks.push(d));
      child.stderr.on('data', (d) => stderrChunks.push(d));

      child.on('error', (err) => {
        if (cmdIndex + 1 < candidates.length) {
          trySpawn(cmdIndex + 1).then(resolve, reject);
        } else {
          reject(err);
        }
      });

      child.on('close', (code) => {
        if (code !== 0) {
          const msg = Buffer.concat(stderrChunks).toString('utf8').trim() || `WebP conversion exited with code ${code}`;
          return reject(new Error(msg));
        }
        const combined = Buffer.concat(stdoutChunks);
        const nlIdx = combined.indexOf(0x0a);
        if (nlIdx === -1) {
          return reject(new Error('Invalid WebP converter output'));
        }
        const meta = JSON.parse(combined.slice(0, nlIdx).toString('utf8'));
        const webpBuffer = combined.slice(nlIdx + 1);
        return resolve({
          buffer: webpBuffer,
          sizeBytes: webpBuffer.length,
          width: meta.width || 0,
          height: meta.height || 0,
        });
      });

      child.stdin.write(inputBuffer);
      child.stdin.end();
    });

  return trySpawn(0);
}

async function validateAndConvertToWebp(buffer, declaredMimeType) {
  const sig = verifyFileMagicBytes(buffer, declaredMimeType);
  if (!sig.valid || !ALLOWED_AVATAR_MIMES.has(sig.detectedMime)) {
    throw Object.assign(
      new Error(sig.error || 'Only JPEG, PNG, and WEBP images are supported'),
      { statusCode: 400 }
    );
  }
  try {
    return await runPythonWebpConverter(buffer);
  } catch (err) {
    // Fallback for Node-only AWS/cloud hosts without Python Pillow when client uploads valid WebP
    if (sig.detectedMime === 'image/webp') {
      return {
        buffer,
        sizeBytes: buffer.length,
        width: 0,
        height: 0,
      };
    }
    throw Object.assign(
      new Error(`Image WebP conversion failed: ${err.message}`),
      { statusCode: 422 }
    );
  }
}

module.exports = {
  ALLOWED_AVATAR_MIMES,
  MAX_AVATAR_BYTES,
  parseMultipartSingleFile,
  validateAndConvertToWebp,
};
