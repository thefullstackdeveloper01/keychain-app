'use strict';
const logger = require('../lib/logger');
const { HttpError, badRequest } = require('../lib/errors');

module.exports = function errorHandler(err, req, res, _next) {
  let e = err;
  if (e.name === 'MulterError') {
    e = badRequest(e.code === 'LIMIT_FILE_SIZE' ? 'Image must be under 3 MB.' : 'Upload failed.');
  } else if (e.type === 'entity.parse.failed') {
    e = badRequest('Malformed JSON request.');
  } else if (e.type === 'entity.too.large') {
    e = new HttpError(413, 'Request is too large.');
  }

  const status = e.status || e.statusCode || 500;
  if (status >= 500) logger.error({ err, path: req.path }, 'request failed');

  res.status(status).json({
    error: status >= 500 ? 'Something went wrong on our side. Please try again.' : e.message,
    ...(e.details ? { details: e.details } : {}),
  });
};
