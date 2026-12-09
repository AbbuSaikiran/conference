const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { createDatabase } = require('../src/db');
const { createAppHandler } = require('../src/router');

function createTestClient() {
  const tempUploads = fs.mkdtempSync(path.join(os.tmpdir(), 'icast-uploads-'));
  const rootDir = path.join(__dirname, '..');
  const db = createDatabase(':memory:');
  const handler = createAppHandler({ db, rootDir, uploadsDir: tempUploads });

  async function request(method, urlPath, { headers = {}, body = null } = {}) {
    const req = new PassThrough();
    req.method = method;
    req.url = urlPath;
    req.headers = { host: '127.0.0.1:3000', ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])) };

    const chunks = [];
    let statusCode = 200;
    const resHeaders = {};
    const res = new PassThrough();
    res.writeHead = (code, hdrs = {}) => {
      statusCode = code;
      for (const [k, v] of Object.entries(hdrs)) {
        resHeaders[k.toLowerCase()] = v;
      }
      return res;
    };
    res.setHeader = (k, v) => { resHeaders[k.toLowerCase()] = v; };
    res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));

    const done = new Promise((resolve, reject) => {
      res.on('finish', () => {
        const buf = Buffer.concat(chunks);
        resolve({
          status: statusCode,
          headers: resHeaders,
          buffer: buf,
          text: () => buf.toString('utf8'),
          json: () => JSON.parse(buf.toString('utf8'))
        });
      });
      res.on('error', reject);
    });

    const handlerPromise = handler(req, res);
    if (body !== null && body !== undefined) {
      if (Buffer.isBuffer(body)) {
        req.end(body);
      } else if (typeof body === 'string') {
        req.end(Buffer.from(body, 'utf8'));
      } else {
        req.end(Buffer.from(JSON.stringify(body), 'utf8'));
      }
    } else {
      req.end();
    }

    await handlerPromise;
    return done;
  }

  return {
    request,
    close: () => {
      db.close();
      fs.rmSync(tempUploads, { recursive: true, force: true });
    }
  };
}

function buildMultipart(fields, file) {
  const boundary = '----IcastTestBoundary7MA4YWxkTrZu0gW';
  const parts = [];
  for (const [key, val] of Object.entries(fields)) {
    parts.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${val}\r\n`,
      'utf8'
    ));
  }
  if (file) {
    parts.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
      'utf8'
    ));
    parts.push(file.data);
    parts.push(Buffer.from('\r\n', 'utf8'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat(parts)
  };
}

test('Full-stack API: conference, speakers, chairs, sessions, papers PDF upload, registrations', async () => {
  const client = createTestClient();
  try {
    // 1. Static files
    const homeRes = await client.request('GET', '/');
    assert.equal(homeRes.status, 200);
    assert.match(homeRes.text(), /ICAST 2027/);

    const cssRes = await client.request('GET', '/css/styles.css');
    assert.equal(cssRes.status, 200);

    const jsRes = await client.request('GET', '/js/app.js');
    assert.equal(jsRes.status, 200);

    // 2. Seeded data
    const conf = (await client.request('GET', '/api/conference')).json();
    assert.equal(conf.name, 'ICAST 2027');

    const speakers = (await client.request('GET', '/api/speakers')).json();
    assert.ok(speakers.length >= 6);

    const chairs = (await client.request('GET', '/api/chairs')).json();
    assert.ok(chairs.length >= 5);

    const sessions = (await client.request('GET', '/api/sessions')).json();
    assert.ok(sessions.length >= 6);

    // 3. Auth protection & login
    const unauthSpeaker = await client.request('POST', '/api/speakers', {
      headers: { 'content-type': 'application/json' },
      body: { name: 'Test', affiliation: 'Uni', talk_title: 'Talk' }
    });
    assert.equal(unauthSpeaker.status, 401);

    const badLogin = await client.request('POST', '/api/auth/login', {
      headers: { 'content-type': 'application/json' },
      body: { passcode: 'wrong' }
    });
    assert.equal(badLogin.status, 401);

    const loginRes = await client.request('POST', '/api/auth/login', {
      headers: { 'content-type': 'application/json' },
      body: { passcode: 'icast2027-chair' }
    });
    assert.equal(loginRes.status, 200);
    const { token } = loginRes.json();
    assert.ok(token);

    const authHeaders = {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`
    };

    // 4. Add, update speaker
    const addSpkRes = await client.request('POST', '/api/speakers', {
      headers: authHeaders,
      body: {
        name: 'Dr. Sita Ramakrishna',
        role: 'Keynote',
        affiliation: 'IIIT Hyderabad',
        track: 'Artificial intelligence',
        talk_title: 'Edge AI for Monsoon Prediction',
        bio: 'Researches low-power edge inference.',
        session_day: 'Day 2 · 19 Jun',
        session_time: '16:00 IST'
      }
    });
    assert.equal(addSpkRes.status, 201);
    const newSpeaker = addSpkRes.json();
    assert.equal(newSpeaker.name, 'Dr. Sita Ramakrishna');

    const updSpkRes = await client.request('PUT', `/api/speakers/${newSpeaker.id}`, {
      headers: authHeaders,
      body: { session_time: '16:30 IST' }
    });
    assert.equal(updSpkRes.status, 200);
    assert.equal(updSpkRes.json().session_time, '16:30 IST');

    // 5. Add chair
    const addChairRes = await client.request('POST', '/api/chairs', {
      headers: authHeaders,
      body: {
        name: 'Prof. Rajeshwari Rao',
        title: 'Publication Chair',
        track: 'All Tracks',
        affiliation: 'NIT Warangal',
        email: 'pub.chair@icast2027.org',
        bio: 'Manages proceedings publication.'
      }
    });
    assert.equal(addChairRes.status, 201);
    const newChair = addChairRes.json();
    assert.equal(newChair.title, 'Publication Chair');

    // 6. Add conference session linked to new speaker & new chair
    const addSessRes = await client.request('POST', '/api/sessions', {
      headers: authHeaders,
      body: {
        day: 'Day 2 · 19 Jun',
        time_slot: '16:30 – 17:30 IST',
        title: 'Special Session: Edge AI for Monsoon Prediction',
        track: 'Artificial intelligence',
        room: 'Charminar Main Hall',
        session_type: 'Keynote',
        speaker_id: newSpeaker.id,
        chair_id: newChair.id,
        description: 'Live benchmark walkthrough.'
      }
    });
    assert.equal(addSessRes.status, 201);
    const newSess = addSessRes.json();
    assert.equal(newSess.speaker_name, 'Dr. Sita Ramakrishna');
    assert.equal(newSess.chair_name, 'Prof. Rajeshwari Rao');

    // 7. Update conference metadata
    const updConfRes = await client.request('PUT', '/api/conference', {
      headers: authHeaders,
      body: { venue: 'HICC Novotel Main Complex, Hyderabad' }
    });
    assert.equal(updConfRes.status, 200);
    assert.equal(updConfRes.json().venue, 'HICC Novotel Main Complex, Hyderabad');

    // 8. Multipart PDF Paper Upload
    const mp = buildMultipart(
      {
        title: 'Monsoon Solar Microgrid Forecasting Using TinyML',
        track: 'Green energy',
        email: 'author.test@college.edu',
        authors: 'Asha Kiran, NIT Warangal',
        abstract: 'This paper presents a comprehensive field evaluation of solar microgrid forecasting across thirty rural community installations in Telangana using quantized temporal convolutional networks deployed on low-cost microcontrollers over twelve consecutive monsoon and dry-season months.',
        keywords: 'TinyML, solar, microgrid',
        agreed: 'true'
      },
      {
        field: 'file',
        filename: 'microgrid-tinyml.pdf',
        contentType: 'application/pdf',
        data: Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF', 'utf8')
      }
    );

    const submitRes = await client.request('POST', '/api/papers', {
      headers: { 'content-type': mp.contentType },
      body: mp.body
    });
    assert.equal(submitRes.status, 201);
    const paper = submitRes.json();
    assert.equal(paper.id, 'P-102');
    assert.equal(paper.has_pdf, true);

    const pdfDownload = await client.request('GET', `/api/papers/${paper.id}/pdf`);
    assert.equal(pdfDownload.status, 200);
    assert.match(pdfDownload.text(), /^%PDF-1\.4/);

    // Author lookup
    const myPapers = (await client.request('GET', '/api/papers?email=author.test@college.edu')).json();
    assert.equal(myPapers.length, 1);
    assert.equal(myPapers[0].id, 'P-102');

    // Chair review update & CSV export
    const patchRes = await client.request('PATCH', `/api/papers/${paper.id}`, {
      headers: authHeaders,
      body: { status: 'Accepted', reviewer_notes: 'Strong evaluation.' }
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.json().status, 'Accepted');

    const csvRes = await client.request('GET', '/api/papers/export.csv', {
      headers: { authorization: `Bearer ${token}` }
    });
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.text(), /P-102/);

    // 9. Registration
    const regRes = await client.request('POST', '/api/registrations', {
      headers: { 'content-type': 'application/json' },
      body: {
        name: 'Vikramaditya Rao',
        email: 'vikram@iith.ac.in',
        affiliation: 'IIT Hyderabad',
        ticket_type: 'Student',
        track_interest: 'Green energy'
      }
    });
    assert.equal(regRes.status, 201);
    assert.match(regRes.json().id, /^REG-/);

    // 10. Directory events & conference alerts
    const events = (await client.request('GET', '/api/events')).json();
    assert.ok(events.length >= 8);

    const addEventRes = await client.request('POST', '/api/events', {
      headers: authHeaders,
      body: {
        title: 'Telangana Rural AI & Water Symposium',
        topic: 'Smart agriculture',
        city: 'Nizamabad',
        country: 'India',
        region: 'Asia',
        month: 'October',
        event_date: '2027-10-14',
        deadline_date: '2027-08-01',
        organizer: 'Telangana Agri Lab'
      }
    });
    assert.equal(addEventRes.status, 201);
    const newEvent = addEventRes.json();
    assert.equal(newEvent.city, 'Nizamabad');

    const alertRes = await client.request('POST', '/api/alerts', {
      headers: { 'content-type': 'application/json' },
      body: {
        email: 'alerts.test@osmania.edu.in',
        topic: 'Smart agriculture',
        city: 'Hyderabad',
        frequency: 'Weekly'
      }
    });
    assert.equal(alertRes.status, 201);
    assert.match(alertRes.json().id, /^ALT-/);

    const alertsList = (await client.request('GET', '/api/alerts', { headers: authHeaders })).json();
    assert.equal(alertsList.length, 1);

    // 11. Delete test records
    assert.equal((await client.request('DELETE', `/api/events/${newEvent.id}`, { headers: authHeaders })).status, 200);
    assert.equal((await client.request('DELETE', `/api/sessions/${newSess.id}`, { headers: authHeaders })).status, 200);
    assert.equal((await client.request('DELETE', `/api/speakers/${newSpeaker.id}`, { headers: authHeaders })).status, 200);
    assert.equal((await client.request('DELETE', `/api/chairs/${newChair.id}`, { headers: authHeaders })).status, 200);
  } finally {
    client.close();
  }
});

test('Vercel serverless entrypoint api/index.js handles requests under VERCEL=1', async () => {
  const prevVercel = process.env.VERCEL;
  const prevDb = process.env.DB_PATH;
  process.env.VERCEL = '1';
  process.env.DB_PATH = ':memory:';
  try {
    const vercelHandler = require('../api/index');
    const req = new PassThrough();
    req.method = 'GET';
    req.url = '/api/speakers';
    req.headers = { host: 'conference-six-gules.vercel.app' };

    const chunks = [];
    let statusCode = 200;
    const res = new PassThrough();
    res.writeHead = (code) => { statusCode = code; return res; };
    res.setHeader = () => {};
    res.on('data', (c) => chunks.push(Buffer.from(c)));
    const done = new Promise((resolve) => res.on('finish', resolve));

    req.end();
    await vercelHandler(req, res);
    await done;

    assert.equal(statusCode, 200);
    const speakers = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    assert.ok(speakers.length >= 6);
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevDb === undefined) delete process.env.DB_PATH;
    else process.env.DB_PATH = prevDb;
  }
});
