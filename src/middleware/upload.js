'use strict';
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const config = require('../config');
const { newToken } = require('../lib/ids');
const { badRequest } = require('../lib/errors');

fs.mkdirSync(config.uploadDir, { recursive: true });

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

const upload = multer({
  storage: multer.diskStorage({
    destination: config.uploadDir,
    filename: (_req, file, cb) => cb(null, `${newToken().slice(0, 24)}${EXT[file.mimetype] || '.bin'}`),
  }),
  limits: { fileSize: 3 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => cb(null, Boolean(EXT[file.mimetype])),
});

/** Checks the real file signature (magic bytes), not just the claimed MIME type. */
function assertImageSignature(filePath) {
  const head = Buffer.alloc(12);
  const fd = fs.openSync(filePath, 'r');
  fs.readSync(fd, head, 0, 12, 0);
  fs.closeSync(fd);
  const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const isPng = head.subarray(0, 4).toString('hex') === '89504e47';
  const isWebp = head.subarray(0, 4).toString() === 'RIFF' && head.subarray(8, 12).toString() === 'WEBP';
  if (!(isJpeg || isPng || isWebp)) {
    fs.unlinkSync(filePath);
    throw badRequest('That file is not a valid JPG, PNG or WEBP image.');
  }
  return path.basename(filePath);
}

module.exports = { upload, assertImageSignature };
