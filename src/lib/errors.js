'use strict';
class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.details = details;
  }
}
const badRequest = (message, details) => new HttpError(400, message, details);
const unauthorized = (message = 'Please log in to continue.') => new HttpError(401, message);
const forbidden = (message = 'You do not have access to this.') => new HttpError(403, message);
const notFound = (message = 'Not found.') => new HttpError(404, message);
const conflict = (message) => new HttpError(409, message);

module.exports = { HttpError, badRequest, unauthorized, forbidden, notFound, conflict };
