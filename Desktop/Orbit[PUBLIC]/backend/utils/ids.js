'use strict';
const crypto = require('crypto');
module.exports = {
  uuid: () => crypto.randomUUID(),
  sha256: (s) => crypto.createHash('sha256').update(s).digest('hex'),
};
