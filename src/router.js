const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');
const { issueChairToken, getChairSession } = require('./auth');
const { readRequestBuffer, parseMultipart } = require('./multipart');

const ALLOWED_PAPER_STATUSES = new Set([
  'Received',
  'In review',
  'Accepted',
  'Revision',
  'Rejected',
  'Withdrawn'
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf'
};

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(payload);
}

function sendError(res, status, message, details) {
  sendJson(res, status, details ? { error: message, details } : { error: message });
}

async function readJsonBody(req) {
  const buf = await readRequestBuffer(req, 1024 * 1024);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw Object.assign(new Error('Invalid JSON payload'), { status: 400 });
  }
}

function requireChair(req, res) {
  const session = getChairSession(req);
  if (!session) {
    sendError(res, 401, 'Chair authorization required. Unlock the Organizer Desk first.');
    return null;
  }
  return session;
}

function isValidEmail(email) {
  return /^\S+@\S+\.\S+$/.test(String(email || '').trim());
}

function nextPaperId(db) {
  const rows = db.prepare('SELECT id FROM papers').all();
  let maxNum = 100;
  for (const row of rows) {
    const m = /^P-?(\d+)$/i.exec(row.id);
    if (m) {
      const n = Number(m[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return `P-${maxNum + 1}`;
}

function sanitizePaperPublic(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    track: row.track,
    email: row.email,
    authors: row.authors,
    abstract: row.abstract,
    keywords: row.keywords,
    file_name: row.file_name,
    has_pdf: Boolean(row.file_path && fs.existsSync(row.file_path)),
    file_size: row.file_size,
    english_polish: Boolean(row.english_polish),
    status: row.status,
    reviewer_notes: row.reviewer_notes,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function createAppHandler({ db, rootDir, uploadsDir }) {
  let safeUploadsDir = uploadsDir;
  try {
    fs.mkdirSync(safeUploadsDir, { recursive: true });
  } catch {
    safeUploadsDir = path.join(require('node:os').tmpdir(), 'icast-uploads');
    fs.mkdirSync(safeUploadsDir, { recursive: true });
  }

  return async function handleRequest(req, res) {
    try {
      const rawUrl = req.headers['x-vercel-original-url'] || req.url;
      const url = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
      const pathname = decodeURIComponent(url.pathname);
      const method = req.method.toUpperCase();

      // Health
      if (method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, service: 'icast-2027', time: new Date().toISOString() });
      }

      // Stats
      if (method === 'GET' && pathname === '/api/stats') {
        const paperRows = db.prepare('SELECT status, COUNT(*) AS cnt FROM papers GROUP BY status').all();
        const byStatus = {};
        let totalPapers = 0;
        for (const r of paperRows) {
          byStatus[r.status] = r.cnt;
          totalPapers += r.cnt;
        }
        const speakers = db.prepare('SELECT COUNT(*) AS cnt FROM speakers').get().cnt;
        const chairs = db.prepare('SELECT COUNT(*) AS cnt FROM chairs').get().cnt;
        const sessions = db.prepare('SELECT COUNT(*) AS cnt FROM sessions').get().cnt;
        const registrations = db.prepare('SELECT COUNT(*) AS cnt FROM registrations').get().cnt;
        const events = db.prepare('SELECT COUNT(*) AS cnt FROM events').get().cnt;
        const alerts = db.prepare('SELECT COUNT(*) AS cnt FROM alerts').get().cnt;

        return sendJson(res, 200, {
          papers: totalPapers,
          byStatus,
          speakers,
          chairs,
          sessions,
          registrations,
          events,
          alerts
        });
      }

      // Auth
      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const token = issueChairToken(body.passcode);
        if (!token) {
          return sendError(res, 401, 'Invalid chair passcode.');
        }
        return sendJson(res, 200, { token, role: 'chair' });
      }

      if (method === 'GET' && pathname === '/api/auth/session') {
        const session = getChairSession(req);
        return sendJson(res, 200, { authenticated: Boolean(session), role: session ? session.role : null });
      }

      // Conference details
      if (method === 'GET' && pathname === '/api/conference') {
        const conf = db.prepare('SELECT * FROM conferences WHERE id = 1').get();
        return sendJson(res, 200, conf);
      }

      if (method === 'PUT' && pathname === '/api/conference') {
        if (!requireChair(req, res)) return;
        const body = await readJsonBody(req);
        const current = db.prepare('SELECT * FROM conferences WHERE id = 1').get();
        const updated = {
          name: String(body.name ?? current.name).trim(),
          subtitle: String(body.subtitle ?? current.subtitle).trim(),
          city: String(body.city ?? current.city).trim(),
          venue: String(body.venue ?? current.venue).trim(),
          start_date: String(body.start_date ?? current.start_date).trim(),
          end_date: String(body.end_date ?? current.end_date).trim(),
          submission_deadline: String(body.submission_deadline ?? current.submission_deadline).trim(),
          decision_date: String(body.decision_date ?? current.decision_date).trim(),
          final_date: String(body.final_date ?? current.final_date).trim(),
          contact_email: String(body.contact_email ?? current.contact_email).trim(),
          about: String(body.about ?? current.about).trim()
        };
        if (!updated.name || !updated.venue) {
          return sendError(res, 400, 'Conference name and venue are required.');
        }
        db.prepare(`
          UPDATE conferences
          SET name = ?, subtitle = ?, city = ?, venue = ?, start_date = ?, end_date = ?,
              submission_deadline = ?, decision_date = ?, final_date = ?, contact_email = ?,
              about = ?, updated_at = datetime('now')
          WHERE id = 1
        `).run(
          updated.name,
          updated.subtitle,
          updated.city,
          updated.venue,
          updated.start_date,
          updated.end_date,
          updated.submission_deadline,
          updated.decision_date,
          updated.final_date,
          updated.contact_email,
          updated.about
        );
        return sendJson(res, 200, db.prepare('SELECT * FROM conferences WHERE id = 1').get());
      }

      // Speakers CRUD
      if (method === 'GET' && pathname === '/api/speakers') {
        const track = url.searchParams.get('track');
        const role = url.searchParams.get('role');
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();
        let rows = db.prepare('SELECT * FROM speakers ORDER BY featured DESC, id ASC').all();
        if (track && track !== 'All') {
          rows = rows.filter((r) => r.track === track);
        }
        if (role && role !== 'All') {
          rows = rows.filter((r) => r.role === role);
        }
        if (q) {
          rows = rows.filter((r) =>
            `${r.name} ${r.affiliation} ${r.talk_title} ${r.track} ${r.bio}`.toLowerCase().includes(q)
          );
        }
        return sendJson(res, 200, rows);
      }

      if (method === 'POST' && pathname === '/api/speakers') {
        if (!requireChair(req, res)) return;
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        const role = String(body.role || 'Invited').trim();
        const affiliation = String(body.affiliation || '').trim();
        const track = String(body.track || 'Artificial intelligence').trim();
        const talkTitle = String(body.talk_title || '').trim();
        const bio = String(body.bio || '').trim();
        const sessionDay = String(body.session_day || 'Day 1 · 18 Jun').trim();
        const sessionTime = String(body.session_time || '10:00 IST').trim();
        const accentColor = String(body.accent_color || '#a8381f').trim();
        const featured = body.featured ? 1 : 0;

        if (name.length < 2 || !affiliation || !talkTitle) {
          return sendError(res, 400, 'Speaker name, affiliation, and talk title are required.');
        }

        const result = db.prepare(`
          INSERT INTO speakers (name, role, affiliation, track, talk_title, bio, session_day, session_time, accent_color, featured)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(name, role, affiliation, track, talkTitle, bio || 'Speaker details to be updated.', sessionDay, sessionTime, accentColor, featured);

        const created = db.prepare('SELECT * FROM speakers WHERE id = ?').get(result.lastInsertRowid);
        return sendJson(res, 201, created);
      }

      const speakerMatch = /^\/api\/speakers\/(\d+)$/.exec(pathname);
      if (speakerMatch) {
        const id = Number(speakerMatch[1]);
        const existing = db.prepare('SELECT * FROM speakers WHERE id = ?').get(id);
        if (!existing) return sendError(res, 404, 'Speaker not found.');

        if (method === 'PUT') {
          if (!requireChair(req, res)) return;
          const body = await readJsonBody(req);
          db.prepare(`
            UPDATE speakers
            SET name = ?, role = ?, affiliation = ?, track = ?, talk_title = ?, bio = ?,
                session_day = ?, session_time = ?, accent_color = ?, featured = ?
            WHERE id = ?
          `).run(
            String(body.name ?? existing.name).trim(),
            String(body.role ?? existing.role).trim(),
            String(body.affiliation ?? existing.affiliation).trim(),
            String(body.track ?? existing.track).trim(),
            String(body.talk_title ?? existing.talk_title).trim(),
            String(body.bio ?? existing.bio).trim(),
            String(body.session_day ?? existing.session_day).trim(),
            String(body.session_time ?? existing.session_time).trim(),
            String(body.accent_color ?? existing.accent_color).trim(),
            body.featured !== undefined ? (body.featured ? 1 : 0) : existing.featured,
            id
          );
          return sendJson(res, 200, db.prepare('SELECT * FROM speakers WHERE id = ?').get(id));
        }

        if (method === 'DELETE') {
          if (!requireChair(req, res)) return;
          db.prepare('DELETE FROM speakers WHERE id = ?').run(id);
          return sendJson(res, 200, { deleted: true, id });
        }
      }

      // Chairs CRUD
      if (method === 'GET' && pathname === '/api/chairs') {
        const rows = db.prepare('SELECT * FROM chairs ORDER BY id ASC').all();
        return sendJson(res, 200, rows);
      }

      if (method === 'POST' && pathname === '/api/chairs') {
        if (!requireChair(req, res)) return;
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        const title = String(body.title || 'Track Chair').trim();
        const track = String(body.track || 'All Tracks').trim();
        const affiliation = String(body.affiliation || '').trim();
        const email = String(body.email || '').trim();
        const bio = String(body.bio || '').trim();

        if (name.length < 2 || !affiliation) {
          return sendError(res, 400, 'Chair name and affiliation are required.');
        }

        const result = db.prepare(`
          INSERT INTO chairs (name, title, track, affiliation, email, bio)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(name, title, track, affiliation, email || 'chairs@icast2027.org', bio || 'Organizing committee member.');

        return sendJson(res, 201, db.prepare('SELECT * FROM chairs WHERE id = ?').get(result.lastInsertRowid));
      }

      const chairMatch = /^\/api\/chairs\/(\d+)$/.exec(pathname);
      if (chairMatch) {
        const id = Number(chairMatch[1]);
        const existing = db.prepare('SELECT * FROM chairs WHERE id = ?').get(id);
        if (!existing) return sendError(res, 404, 'Chair not found.');

        if (method === 'PUT') {
          if (!requireChair(req, res)) return;
          const body = await readJsonBody(req);
          db.prepare(`
            UPDATE chairs
            SET name = ?, title = ?, track = ?, affiliation = ?, email = ?, bio = ?
            WHERE id = ?
          `).run(
            String(body.name ?? existing.name).trim(),
            String(body.title ?? existing.title).trim(),
            String(body.track ?? existing.track).trim(),
            String(body.affiliation ?? existing.affiliation).trim(),
            String(body.email ?? existing.email).trim(),
            String(body.bio ?? existing.bio).trim(),
            id
          );
          return sendJson(res, 200, db.prepare('SELECT * FROM chairs WHERE id = ?').get(id));
        }

        if (method === 'DELETE') {
          if (!requireChair(req, res)) return;
          db.prepare('DELETE FROM chairs WHERE id = ?').run(id);
          return sendJson(res, 200, { deleted: true, id });
        }
      }

      // Conference Sessions CRUD
      if (method === 'GET' && pathname === '/api/sessions') {
        const day = url.searchParams.get('day');
        const track = url.searchParams.get('track');
        let rows = db.prepare(`
          SELECT s.*,
                 sp.name AS speaker_name, sp.role AS speaker_role, sp.affiliation AS speaker_affiliation,
                 ch.name AS chair_name, ch.title AS chair_title
          FROM sessions s
          LEFT JOIN speakers sp ON sp.id = s.speaker_id
          LEFT JOIN chairs ch ON ch.id = s.chair_id
          ORDER BY s.day ASC, s.time_slot ASC, s.id ASC
        `).all();
        if (day && day !== 'All') rows = rows.filter((r) => r.day === day);
        if (track && track !== 'All') rows = rows.filter((r) => r.track === track);
        return sendJson(res, 200, rows);
      }

      if (method === 'POST' && pathname === '/api/sessions') {
        if (!requireChair(req, res)) return;
        const body = await readJsonBody(req);
        const day = String(body.day || 'Day 1 · 18 Jun').trim();
        const timeSlot = String(body.time_slot || '').trim();
        const title = String(body.title || '').trim();
        const track = String(body.track || 'Artificial intelligence').trim();
        const room = String(body.room || 'Charminar Main Hall').trim();
        const sessionType = String(body.session_type || 'Paper Session').trim();
        const speakerId = body.speaker_id ? Number(body.speaker_id) : null;
        const chairId = body.chair_id ? Number(body.chair_id) : null;
        const description = String(body.description || '').trim();

        if (!title || !timeSlot) {
          return sendError(res, 400, 'Session title and time slot are required.');
        }

        const result = db.prepare(`
          INSERT INTO sessions (day, time_slot, title, track, room, session_type, speaker_id, chair_id, description)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(day, timeSlot, title, track, room, sessionType, speakerId, chairId, description || 'Conference program session.');

        const created = db.prepare(`
          SELECT s.*,
                 sp.name AS speaker_name, sp.role AS speaker_role, sp.affiliation AS speaker_affiliation,
                 ch.name AS chair_name, ch.title AS chair_title
          FROM sessions s
          LEFT JOIN speakers sp ON sp.id = s.speaker_id
          LEFT JOIN chairs ch ON ch.id = s.chair_id
          WHERE s.id = ?
        `).get(result.lastInsertRowid);
        return sendJson(res, 201, created);
      }

      const sessionMatch = /^\/api\/sessions\/(\d+)$/.exec(pathname);
      if (sessionMatch) {
        const id = Number(sessionMatch[1]);
        const existing = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id);
        if (!existing) return sendError(res, 404, 'Session not found.');

        if (method === 'DELETE') {
          if (!requireChair(req, res)) return;
          db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
          return sendJson(res, 200, { deleted: true, id });
        }
      }

      // Papers API
      if (method === 'GET' && pathname === '/api/papers/export.csv') {
        if (!requireChair(req, res)) return;
        const rows = db.prepare('SELECT * FROM papers ORDER BY created_at DESC').all();
        const q = (s) => '"' + String(s ?? '').replace(/"/g, '""') + '"';
        const lines = [
          ['ID', 'Title', 'Track', 'Email', 'Authors', 'Status', 'Keywords', 'File', 'Reviewer Notes', 'Submitted'].map(q).join(','),
          ...rows.map((p) =>
            [p.id, p.title, p.track, p.email, p.authors, p.status, p.keywords, p.file_name, p.reviewer_notes, p.created_at]
              .map(q)
              .join(',')
          )
        ];
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="icast2027-papers.csv"'
        });
        return res.end(lines.join('\n'));
      }

      if (method === 'GET' && pathname === '/api/papers') {
        const chairSession = getChairSession(req);
        const email = (url.searchParams.get('email') || '').trim().toLowerCase();
        const idsParam = (url.searchParams.get('ids') || '').trim();
        const statusFilter = url.searchParams.get('status');
        const trackFilter = url.searchParams.get('track');

        let rows;
        if (chairSession) {
          rows = db.prepare('SELECT * FROM papers ORDER BY created_at DESC, id DESC').all();
        } else if (email) {
          rows = db.prepare('SELECT * FROM papers WHERE LOWER(email) = ? ORDER BY created_at DESC').all(email);
        } else if (idsParam) {
          const ids = idsParam.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 50);
          if (!ids.length) return sendJson(res, 200, []);
          const placeholders = ids.map(() => '?').join(',');
          rows = db.prepare(`SELECT * FROM papers WHERE id IN (${placeholders}) ORDER BY created_at DESC`).all(...ids);
        } else {
          return sendError(res, 401, 'Provide your author email (?email=...) or authenticate as a Chair.');
        }

        if (statusFilter && statusFilter !== 'All') {
          rows = rows.filter((r) => r.status === statusFilter);
        }
        if (trackFilter && trackFilter !== 'All') {
          rows = rows.filter((r) => r.track === trackFilter);
        }
        return sendJson(res, 200, rows.map(sanitizePaperPublic));
      }

      if (method === 'POST' && pathname === '/api/papers') {
        const contentType = req.headers['content-type'] || '';
        let fields = {};
        let file = null;

        if (contentType.includes('multipart/form-data')) {
          const raw = await readRequestBuffer(req);
          const parsed = parseMultipart(raw, contentType);
          fields = parsed.fields;
          file = parsed.files.file || null;
        } else {
          fields = await readJsonBody(req);
        }

        const title = String(fields.title || '').trim();
        const track = String(fields.track || '').trim();
        const email = String(fields.email || '').trim();
        const authors = String(fields.authors || '').trim();
        const abstract = String(fields.abstract || '').trim();
        const keywords = String(fields.keywords || '').trim();
        const englishPolish = fields.english_polish === 'true' || fields.english_polish === true ? 1 : 0;
        const agreed = fields.agreed === 'true' || fields.agreed === true;

        const errors = {};
        if (title.length < 5) errors.t = 'Type the full title of your paper (at least 5 characters).';
        if (!track) errors.tr = 'Select a conference track.';
        if (!isValidEmail(email)) errors.em = 'Use a valid email like name@college.edu.';
        if (!authors) errors.au = 'Add at least one author and institution.';
        if (abstract.split(/\s+/).filter(Boolean).length < 30) {
          errors.ab = 'Your abstract needs at least 30 words.';
        }
        if (!agreed) errors.ag = 'Tick the box to confirm originality and anonymization.';

        let savedFileName = String(fields.file_name || '').trim();
        let savedFilePath = '';
        let savedFileSize = 0;

        if (contentType.includes('multipart/form-data')) {
          if (!file || !file.filename || !file.data || file.data.length === 0) {
            errors.fl = 'Attach your paper as a PDF.';
          } else {
            const isPdfExt = file.filename.toLowerCase().endsWith('.pdf');
            const isPdfMime = file.contentType === 'application/pdf';
            const hasPdfMagic = file.data.subarray(0, 5).toString('ascii') === '%PDF-';
            if (!isPdfExt && !isPdfMime && !hasPdfMagic) {
              errors.fl = 'Only PDF files can be uploaded.';
            } else {
              savedFileName = path.basename(file.filename).replace(/[^a-zA-Z0-9._-]/g, '_');
              const uniqueName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${savedFileName}`;
              savedFilePath = path.join(safeUploadsDir, uniqueName);
              fs.writeFileSync(savedFilePath, file.data);
              savedFileSize = file.data.length;
            }
          }
        } else if (!savedFileName) {
          savedFileName = 'submission.pdf';
        }

        if (Object.keys(errors).length > 0) {
          if (savedFilePath && fs.existsSync(savedFilePath)) {
            fs.unlinkSync(savedFilePath);
          }
          return sendError(res, 400, 'Please fix the highlighted fields.', errors);
        }

        const paperId = nextPaperId(db);
        db.prepare(`
          INSERT INTO papers (
            id, title, track, email, authors, abstract, keywords,
            file_name, file_path, file_size, english_polish, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Received')
        `).run(
          paperId,
          title,
          track,
          email,
          authors,
          abstract,
          keywords,
          savedFileName,
          savedFilePath,
          savedFileSize,
          englishPolish
        );

        const created = db.prepare('SELECT * FROM papers WHERE id = ?').get(paperId);
        return sendJson(res, 201, sanitizePaperPublic(created));
      }

      const paperPdfMatch = /^\/api\/papers\/([^/]+)\/pdf$/.exec(pathname);
      if (paperPdfMatch && method === 'GET') {
        const paper = db.prepare('SELECT * FROM papers WHERE id = ?').get(paperPdfMatch[1]);
        if (!paper) return sendError(res, 404, 'Paper not found.');
        if (!paper.file_path || !fs.existsSync(paper.file_path)) {
          return sendError(res, 404, 'No PDF binary stored for this sample entry.');
        }
        res.writeHead(200, {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `inline; filename="${paper.file_name}"`
        });
        return fs.createReadStream(paper.file_path).pipe(res);
      }

      const paperWithdrawMatch = /^\/api\/papers\/([^/]+)\/withdraw$/.exec(pathname);
      if (paperWithdrawMatch && method === 'POST') {
        const paper = db.prepare('SELECT * FROM papers WHERE id = ?').get(paperWithdrawMatch[1]);
        if (!paper) return sendError(res, 404, 'Paper not found.');
        const body = await readJsonBody(req);
        const chairSession = getChairSession(req);
        const emailMatch = body.email && String(body.email).trim().toLowerCase() === paper.email.toLowerCase();
        if (!chairSession && !emailMatch) {
          return sendError(res, 403, 'Provide the submitting author email to withdraw.');
        }
        if (paper.status === 'Accepted' || paper.status === 'Rejected') {
          return sendError(res, 400, 'Finalized papers cannot be withdrawn.');
        }
        db.prepare(`UPDATE papers SET status = 'Withdrawn', updated_at = datetime('now') WHERE id = ?`).run(paper.id);
        return sendJson(res, 200, sanitizePaperPublic(db.prepare('SELECT * FROM papers WHERE id = ?').get(paper.id)));
      }

      const paperUpdateMatch = /^\/api\/papers\/([^/]+)$/.exec(pathname);
      if (paperUpdateMatch && method === 'PATCH') {
        if (!requireChair(req, res)) return;
        const paper = db.prepare('SELECT * FROM papers WHERE id = ?').get(paperUpdateMatch[1]);
        if (!paper) return sendError(res, 404, 'Paper not found.');
        const body = await readJsonBody(req);
        const nextStatus = body.status !== undefined ? String(body.status).trim() : paper.status;
        if (!ALLOWED_PAPER_STATUSES.has(nextStatus)) {
          return sendError(res, 400, 'Invalid paper status.');
        }
        const nextNotes = body.reviewer_notes !== undefined ? String(body.reviewer_notes) : paper.reviewer_notes;
        db.prepare(`
          UPDATE papers SET status = ?, reviewer_notes = ?, updated_at = datetime('now') WHERE id = ?
        `).run(nextStatus, nextNotes, paper.id);
        return sendJson(res, 200, sanitizePaperPublic(db.prepare('SELECT * FROM papers WHERE id = ?').get(paper.id)));
      }

      // Attendee Registrations
      if (method === 'GET' && pathname === '/api/registrations') {
        if (!requireChair(req, res)) return;
        const rows = db.prepare('SELECT * FROM registrations ORDER BY created_at DESC').all();
        return sendJson(res, 200, rows);
      }

      if (method === 'POST' && pathname === '/api/registrations') {
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        const email = String(body.email || '').trim();
        const affiliation = String(body.affiliation || '').trim();
        const ticketType = String(body.ticket_type || 'Academic').trim();
        const trackInterest = String(body.track_interest || 'Artificial intelligence').trim();

        if (name.length < 2 || !isValidEmail(email) || !affiliation) {
          return sendError(res, 400, 'Name, valid email, and affiliation are required to register.');
        }

        const regId = `REG-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        db.prepare(`
          INSERT INTO registrations (id, name, email, affiliation, ticket_type, track_interest)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(regId, name, email, affiliation, ticketType, trackInterest);

        return sendJson(res, 201, db.prepare('SELECT * FROM registrations WHERE id = ?').get(regId));
      }

      // Directory Events CRUD
      if (method === 'GET' && pathname === '/api/events') {
        const topic = url.searchParams.get('topic');
        const city = url.searchParams.get('city');
        const month = url.searchParams.get('month');
        const region = url.searchParams.get('region');
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();

        let rows = db.prepare('SELECT * FROM events ORDER BY event_date ASC, id ASC').all();
        if (topic && topic !== 'All') rows = rows.filter((r) => r.topic === topic);
        if (city && city !== 'All') rows = rows.filter((r) => r.city === city);
        if (month && month !== 'All') rows = rows.filter((r) => r.month === month);
        if (region && region !== 'All') rows = rows.filter((r) => r.region === region);
        if (q) {
          rows = rows.filter((r) =>
            `${r.title} ${r.topic} ${r.city} ${r.country} ${r.region} ${r.month} ${r.organizer} ${r.summary}`
              .toLowerCase()
              .includes(q)
          );
        }
        return sendJson(res, 200, rows);
      }

      if (method === 'POST' && pathname === '/api/events') {
        if (!requireChair(req, res)) return;
        const body = await readJsonBody(req);
        const title = String(body.title || '').trim();
        const topic = String(body.topic || 'Artificial intelligence').trim();
        const city = String(body.city || '').trim();
        const country = String(body.country || 'India').trim();
        const region = String(body.region || 'Asia').trim();
        const month = String(body.month || 'June').trim();
        const eventDate = String(body.event_date || '2027-06-18').trim();
        const deadlineDate = String(body.deadline_date || '2027-03-15').trim();
        const format = String(body.format || 'In-person & Hybrid').trim();
        const organizer = String(body.organizer || '').trim();
        const summary = String(body.summary || '').trim();

        if (title.length < 3 || !city || !organizer) {
          return sendError(res, 400, 'Event title, city, and organizer are required.');
        }

        const result = db.prepare(`
          INSERT INTO events (
            title, topic, city, country, region, month, event_date, deadline_date, format, organizer, summary
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(title, topic, city, country, region, month, eventDate, deadlineDate, format, organizer, summary || 'Academic conference listing.');

        return sendJson(res, 201, db.prepare('SELECT * FROM events WHERE id = ?').get(result.lastInsertRowid));
      }

      const eventMatch = /^\/api\/events\/(\d+)$/.exec(pathname);
      if (eventMatch && method === 'DELETE') {
        if (!requireChair(req, res)) return;
        const id = Number(eventMatch[1]);
        const existing = db.prepare('SELECT * FROM events WHERE id = ?').get(id);
        if (!existing) return sendError(res, 404, 'Event not found.');
        db.prepare('DELETE FROM events WHERE id = ?').run(id);
        return sendJson(res, 200, { deleted: true, id });
      }

      // Conference Email Alerts
      if (method === 'GET' && pathname === '/api/alerts') {
        if (!requireChair(req, res)) return;
        const rows = db.prepare('SELECT * FROM alerts ORDER BY created_at DESC').all();
        return sendJson(res, 200, rows);
      }

      if (method === 'POST' && pathname === '/api/alerts') {
        const body = await readJsonBody(req);
        const email = String(body.email || '').trim();
        const topic = String(body.topic || 'All Topics').trim();
        const city = String(body.city || 'All Cities').trim();
        const frequency = String(body.frequency || 'Weekly').trim();

        if (!isValidEmail(email)) {
          return sendError(res, 400, 'Please enter a valid email address.');
        }

        const alertId = `ALT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        db.prepare(`
          INSERT INTO alerts (id, email, topic, city, frequency)
          VALUES (?, ?, ?, ?, ?)
        `).run(alertId, email, topic, city, frequency);

        return sendJson(res, 201, db.prepare('SELECT * FROM alerts WHERE id = ?').get(alertId));
      }

      // Unknown API route
      if (pathname.startsWith('/api/')) {
        return sendError(res, 404, `Endpoint not found: ${method} ${pathname}`);
      }

      // Static file serving (public/ and root index.html)
      if (method === 'GET' || method === 'HEAD') {
        let relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        if (relPath.includes('..')) {
          return sendError(res, 403, 'Forbidden');
        }
        const publicCandidate = path.join(rootDir, 'public', relPath);
        const rootCandidate = path.join(rootDir, relPath);
        const target = fs.existsSync(publicCandidate) && fs.statSync(publicCandidate).isFile()
          ? publicCandidate
          : (fs.existsSync(rootCandidate) && fs.statSync(rootCandidate).isFile() ? rootCandidate : null);

        if (target) {
          const ext = path.extname(target).toLowerCase();
          res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
          if (method === 'HEAD') return res.end();
          return fs.createReadStream(target).pipe(res);
        }
      }

      return sendError(res, 404, 'Not found');
    } catch (err) {
      const status = err.status || 500;
      return sendError(res, status, err.message || 'Internal server error');
    }
  };
}

module.exports = { createAppHandler };
