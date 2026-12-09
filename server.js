const http = require('node:http');
const path = require('node:path');
const { createDatabase } = require('./src/db');
const { createAppHandler } = require('./src/router');

function createServer(options = {}) {
  const rootDir = options.rootDir || __dirname;
  const uploadsDir = options.uploadsDir || path.join(rootDir, 'uploads');
  const db = createDatabase(options.dbPath);
  const handler = createAppHandler({ db, rootDir, uploadsDir });
  const server = http.createServer(handler);
  return { server, db };
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const { server } = createServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`ICAST 2027 conference server running at http://127.0.0.1:${port}`);
  });
}

module.exports = { createServer };
