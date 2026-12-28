'use strict';
const { badRequest } = require('../lib/errors');

/** Validates req[source] with a zod schema. Parsed data lands on req.valid. */
function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) {
      const details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
      return next(badRequest(details[0]?.message || 'Please check the form.', details));
    }
    req.valid = result.data;
    next();
  };
}

module.exports = { validate };
