const os = require('node:os');
const path = require('node:path');
const { createDatabase } = require('../src/db');
const { createAppHandler } = require('../src/router');

let cachedHandler = null;

function getHandler() {
  if (!cachedHandler) {
    const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
    const rootDir = path.join(__dirname, '..');
    const dbPath = process.env.DB_PATH || (isServerless ? path.join(os.tmpdir(), 'icast2027.db') : undefined);
    const uploadsDir = isServerless
      ? path.join(os.tmpdir(), 'icast-uploads')
      : path.join(rootDir, 'uploads');

    const db = createDatabase(dbPath);
    cachedHandler = createAppHandler({ db, rootDir, uploadsDir });
  }
  return cachedHandler;
}

module.exports = async (req, res) => {
  const handler = getHandler();
  return handler(req, res);
};
