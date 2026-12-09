const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DEFAULT_DB_PATH = IS_SERVERLESS
  ? path.join(os.tmpdir(), 'icast2027.db')
  : path.join(__dirname, '..', 'data', 'icast2027.db');

function createDatabase(dbPath = process.env.DB_PATH || DEFAULT_DB_PATH) {
  let activePath = dbPath;
  if (activePath !== ':memory:') {
    try {
      fs.mkdirSync(path.dirname(activePath), { recursive: true });
    } catch {
      activePath = path.join(os.tmpdir(), 'icast2027.db');
      fs.mkdirSync(path.dirname(activePath), { recursive: true });
    }
  }

  let db;
  try {
    db = new DatabaseSync(activePath);
    if (activePath !== ':memory:') {
      db.exec('PRAGMA journal_mode = WAL;');
    }
  } catch {
    db = new DatabaseSync(':memory:');
  }
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS conferences (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      slug TEXT NOT NULL,
      name TEXT NOT NULL,
      subtitle TEXT NOT NULL,
      city TEXT NOT NULL,
      venue TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      submission_deadline TEXT NOT NULL,
      decision_date TEXT NOT NULL,
      final_date TEXT NOT NULL,
      contact_email TEXT NOT NULL,
      about TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS speakers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      affiliation TEXT NOT NULL,
      track TEXT NOT NULL,
      talk_title TEXT NOT NULL,
      bio TEXT NOT NULL,
      session_day TEXT NOT NULL,
      session_time TEXT NOT NULL,
      accent_color TEXT NOT NULL DEFAULT '#a8381f',
      featured INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS chairs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      title TEXT NOT NULL,
      track TEXT NOT NULL,
      affiliation TEXT NOT NULL,
      email TEXT NOT NULL,
      bio TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      day TEXT NOT NULL,
      time_slot TEXT NOT NULL,
      title TEXT NOT NULL,
      track TEXT NOT NULL,
      room TEXT NOT NULL,
      session_type TEXT NOT NULL,
      speaker_id INTEGER REFERENCES speakers(id) ON DELETE SET NULL,
      chair_id INTEGER REFERENCES chairs(id) ON DELETE SET NULL,
      description TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS papers (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      track TEXT NOT NULL,
      email TEXT NOT NULL,
      authors TEXT NOT NULL,
      abstract TEXT NOT NULL,
      keywords TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      file_size INTEGER NOT NULL DEFAULT 0,
      english_polish INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Received',
      reviewer_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS registrations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      affiliation TEXT NOT NULL,
      ticket_type TEXT NOT NULL,
      track_interest TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      topic TEXT NOT NULL,
      city TEXT NOT NULL,
      country TEXT NOT NULL,
      region TEXT NOT NULL,
      month TEXT NOT NULL,
      event_date TEXT NOT NULL,
      deadline_date TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'In-person & Hybrid',
      organizer TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      topic TEXT NOT NULL,
      city TEXT NOT NULL,
      frequency TEXT NOT NULL DEFAULT 'Weekly',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  seedInitialData(db);
  return db;
}

function seedInitialData(db) {
  const confCount = db.prepare('SELECT COUNT(*) AS cnt FROM conferences').get().cnt;
  if (confCount === 0) {
    db.prepare(`
      INSERT INTO conferences (
        id, slug, name, subtitle, city, venue, start_date, end_date,
        submission_deadline, decision_date, final_date, contact_email, about
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      1,
      'icast-2027',
      'ICAST 2027',
      'Research on AI and sustainable technology, in the city of Charminar',
      'Hyderabad, Telangana',
      'HICC Novotel & HITEX Convention Centre, Madhapur, Hyderabad',
      '2027-06-18',
      '2027-06-20',
      '2027-03-15',
      '2027-04-20',
      '2027-05-10',
      'icast2027@example.org',
      'Three days in Hyderabad bringing together AI researchers, agricultural scientists, clean-energy engineers, and urban planners to share field-tested systems that work in the real world.'
    );
  }

  const speakerCount = db.prepare('SELECT COUNT(*) AS cnt FROM speakers').get().cnt;
  if (speakerCount === 0) {
    const insertSpeaker = db.prepare(`
      INSERT INTO speakers (
        name, role, affiliation, track, talk_title, bio, session_day, session_time, accent_color, featured
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const seedSpeakers = [
      [
        'Dr. Ananya Deshmukh',
        'Keynote',
        'IIIT Hyderabad · Machine Learning Lab',
        'Artificial intelligence',
        'Small, Honest Models for Regional Languages and Rural Clinics',
        'Leads work on compact multilingual language models deployed offline on clinic tablets across Telangana and Maharashtra, focusing on calibration and failure disclosure.',
        'Day 1 · 18 Jun',
        '09:30 IST',
        '#a8381f',
        1
      ],
      [
        'Prof. Venkata Rao Kotha',
        'Keynote',
        'PJTSAU Rajendranagar, Hyderabad',
        'Smart agriculture',
        'Soil Moisture Telemetry and Monsoon-Aware Scheduling for Dryland Farms',
        'Agronomist and sensor systems researcher working with 400+ smallholder cotton and pulse farms across the Deccan plateau over six cropping seasons.',
        'Day 1 · 18 Jun',
        '11:15 IST',
        '#1d7a4a',
        1
      ],
      [
        'Er. Meenakshi Sundaram',
        'Keynote',
        'Centre for Clean Grid Systems, IIT Madras',
        'Green energy',
        'Community Solar Microgrids and Second-Life EV Batteries for Peri-Urban Buses',
        'Directs grid-integration testbeds combining rooftop PV, stationary LFP storage, and depot fast-charging controllers for state transit fleets.',
        'Day 2 · 19 Jun',
        '09:30 IST',
        '#16215b',
        1
      ],
      [
        'Dr. Farhan Siddiqui',
        'Invited',
        'Telangana Urban Flood & Climate Observatory',
        'Smart cities',
        'Ward-Level Urban Flood Forecasting Using Low-Cost Drain Gauges',
        'Built Hyderabad’s open ward-level stormwater sensor network integrating radar rainfall nowcasts with citizen waterlogging reports.',
        'Day 2 · 19 Jun',
        '14:00 IST',
        '#b87400',
        0
      ],
      [
        'Dr. Kavitha Nambiar',
        'Workshop Lead',
        'IISc Bengaluru · Sustainable Computing',
        'Artificial intelligence',
        'Measuring True Carbon and Water Cost of Inference Pipelines',
        'Author of open-source energy-telemetry benchmarks for edge and cloud ML workloads in tropical data centres.',
        'Day 3 · 20 Jun',
        '10:00 IST',
        '#a8381f',
        0
      ],
      [
        'Srinivasulu Goud',
        'Panelist',
        'Deccan Agri-Tech Cooperative, Warangal',
        'Smart agriculture',
        'Why Farmers Ignore Dashboard Alerts—And What Actually Gets Adopted',
        'Field coordinator bridging voice-first Telugu advisories and cooperative seed-banking across 180 villages.',
        'Day 3 · 20 Jun',
        '15:00 IST',
        '#1d7a4a',
        0
      ]
    ];

    for (const s of seedSpeakers) {
      insertSpeaker.run(...s);
    }
  }

  const chairCount = db.prepare('SELECT COUNT(*) AS cnt FROM chairs').get().cnt;
  if (chairCount === 0) {
    const insertChair = db.prepare(`
      INSERT INTO chairs (name, title, track, affiliation, email, bio)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const seedChairs = [
      [
        'Prof. Madhavi Latha Reddy',
        'General Chair',
        'All Tracks',
        'Osmania University, Hyderabad',
        'general.chair@icast2027.org',
        'Professor of Systems Engineering overseeing conference vision, accessibility grants, and student travel bursaries.'
      ],
      [
        'Dr. Karthikeya Varma',
        'Program Chair',
        'Artificial intelligence',
        'IIIT Hyderabad',
        'program.chair@icast2027.org',
        'Coordinates the double-blind three-reviewer pipeline and chairs the AI accountability track.'
      ],
      [
        'Dr. Padmavathi Devi',
        'Track Chair',
        'Smart agriculture',
        'ICRISAT Patancheru',
        'agri.chair@icast2027.org',
        'Leads peer review for crop resilience, soil sensing, and low-resource farm automation submissions.'
      ],
      [
        'Prof. Arvind Kulkarni',
        'Track Chair',
        'Green energy',
        'IIT Hyderabad',
        'energy.chair@icast2027.org',
        'Specializes in power electronics, microgrid protection, and clean mobility infrastructure.'
      ],
      [
        'Dr. Ayesha Begum',
        'Organizing Chair',
        'Smart cities',
        'JNTU Hyderabad',
        'local.chair@icast2027.org',
        'Manages venue logistics, author English-polish mentorship pairing, and local civic demos.'
      ]
    ];

    for (const c of seedChairs) {
      insertChair.run(...c);
    }
  }

  const sessionCount = db.prepare('SELECT COUNT(*) AS cnt FROM sessions').get().cnt;
  if (sessionCount === 0) {
    const insertSession = db.prepare(`
      INSERT INTO sessions (
        day, time_slot, title, track, room, session_type, speaker_id, chair_id, description
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const seedSessions = [
      [
        'Day 1 · 18 Jun',
        '09:30 – 10:45 IST',
        'Opening Keynote: Small, Honest Models for Regional Languages and Rural Clinics',
        'Artificial intelligence',
        'Charminar Main Hall',
        'Keynote',
        1,
        1,
        'Inaugural address exploring trustworthy, low-footprint AI deployed in primary health centres.'
      ],
      [
        'Day 1 · 18 Jun',
        '11:15 – 12:30 IST',
        'Dryland Soil Sensing & Monsoon-Aware Irrigation',
        'Smart agriculture',
        'Golconda Hall B',
        'Keynote',
        2,
        3,
        'Field data from six seasons of farmer-co-designed telemetry across Telangana.'
      ],
      [
        'Day 2 · 19 Jun',
        '09:30 – 10:45 IST',
        'Community Solar Microgrids & Electric Bus Depots',
        'Green energy',
        'Charminar Main Hall',
        'Keynote',
        3,
        4,
        'Practical architectures for balancing depot fast charging with rooftop solar generation.'
      ],
      [
        'Day 2 · 19 Jun',
        '14:00 – 15:30 IST',
        'Civic Sensors: Urban Flood Warning & Air Quality Networks',
        'Smart cities',
        'Kakatiya Room C',
        'Paper Session',
        4,
        5,
        'Short paper presentations and live telemetry demo from Hyderabad municipal wards.'
      ],
      [
        'Day 3 · 20 Jun',
        '10:00 – 12:00 IST',
        'Hands-on Workshop: Auditing ML Energy & Water Footprints',
        'Artificial intelligence',
        'Workshop Studio 1',
        'Workshop',
        5,
        2,
        'Bring your laptop to profile model inference power draw and latency tradeoffs.'
      ],
      [
        'Day 3 · 20 Jun',
        '15:00 – 16:30 IST',
        'Closing Townhall: Bridging Lab Prototypes & Field Reality',
        'Smart agriculture',
        'Charminar Main Hall',
        'Panel',
        6,
        1,
        'Open Q&A with farmers, city engineers, and young researchers.'
      ]
    ];

    for (const sess of seedSessions) {
      insertSession.run(...sess);
    }
  }

  const paperCount = db.prepare('SELECT COUNT(*) AS cnt FROM papers').get().cnt;
  if (paperCount === 0) {
    db.prepare(`
      INSERT INTO papers (
        id, title, track, email, authors, abstract, keywords, file_name, file_path, file_size, english_polish, status, reviewer_notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'P-101',
      'Low-Cost LoRaWAN Soil Moisture Mesh for Rainfed Cotton in Adilabad',
      'Smart agriculture',
      'ravi.demo@osmania.edu.in',
      'Anonymous Authors (Double-Blind Review)',
      'We evaluate a 24-node solar-assisted LoRaWAN capacitive soil sensor deployment across twelve smallholder rainfed cotton plots in Adilabad district during Kharif 2026. Calibration against gravimetric samples reduced volumetric error below 3.1%, extending battery autonomy beyond 14 months while delivering Telugu voice alerts.',
      'LoRaWAN, soil sensing, dryland farming, Telangana',
      'sample-lora-soil-paper.pdf',
      '',
      0,
      0,
      'In review',
      'Strong field evaluation; Reviewer 2 requested battery degradation curve in final camera-ready version.'
    );
  }

  const eventCount = db.prepare('SELECT COUNT(*) AS cnt FROM events').get().cnt;
  if (eventCount === 0) {
    const insertEvent = db.prepare(`
      INSERT INTO events (
        title, topic, city, country, region, month, event_date, deadline_date, format, organizer, summary
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const seedEvents = [
      [
        'ICAST 2027 · International Conference on AI & Sustainable Tech',
        'Artificial intelligence',
        'Hyderabad',
        'India',
        'Asia',
        'June',
        '2027-06-18',
        '2027-03-15',
        'In-person · HICC Hyderabad',
        'ICAST Consortium & Telangana Research Forum',
        'Flagship three-day conference featuring four technical tracks, peer-reviewed proceedings, and hands-on field demos.'
      ],
      [
        'Deccan Dryland Agronomy & Sensor Workshop',
        'Smart agriculture',
        'Warangal',
        'India',
        'Asia',
        'March',
        '2027-03-22',
        '2027-02-10',
        'In-person · Field Station',
        'Deccan Agri-Tech Cooperative',
        'Practical field trials on LoRaWAN soil moisture telemetry, millet yield forecasting, and drip scheduling.'
      ],
      [
        'South Asia Clean Grid & EV Storage Summit',
        'Green energy',
        'Chennai',
        'India',
        'Asia',
        'April',
        '2027-04-14',
        '2027-02-28',
        'Hybrid',
        'Centre for Clean Grid Systems',
        'Grid-scale solar microgrids, LFP second-life batteries, and electric public transit depot architectures.'
      ],
      [
        'Urban Monsoon Resilience & Civic Data Forum',
        'Smart cities',
        'Bengaluru',
        'India',
        'Asia',
        'May',
        '2027-05-09',
        '2027-03-05',
        'In-person',
        'Civic Sensors Collective',
        'Low-cost stormwater drain sensing, real-time air-quality mapping, and flood warning pipelines.'
      ],
      [
        'Low-Resource Multilingual NLP Symposium',
        'Artificial intelligence',
        'Pune',
        'India',
        'Asia',
        'July',
        '2027-07-16',
        '2027-05-01',
        'Hybrid',
        'Indic Language Computing Group',
        'Compact language models, speech interfaces for regional healthcare, and transparent error auditing.'
      ],
      [
        'Asia-Pacific Solar Microgrids & Rural Electrification Colloquium',
        'Green energy',
        'Singapore',
        'Singapore',
        'Asia',
        'August',
        '2027-08-21',
        '2027-06-10',
        'In-person & Livestream',
        'APAC Energy Network',
        'Peer-reviewed papers on community energy cooperatives and DC microgrid protection.'
      ],
      [
        'European Workshop on Climate-Smart Water Systems',
        'Smart agriculture',
        'Zurich',
        'Switzerland',
        'Europe',
        'September',
        '2027-09-12',
        '2027-06-30',
        'In-person',
        'HydroSense Europe',
        'Watershed modeling, satellite evapotranspiration estimates, and open irrigation datasets.'
      ],
      [
        'Global Public Health & Urban Mobility Analytics Conference',
        'Smart cities',
        'New Delhi',
        'India',
        'Asia',
        'November',
        '2027-11-04',
        '2027-08-18',
        'Hybrid',
        'Urban Systems Initiative',
        'Transit equity, heat-island mitigation, and open environmental health registries.'
      ]
    ];

    for (const ev of seedEvents) {
      insertEvent.run(...ev);
    }
  }
}

module.exports = {
  createDatabase,
  DEFAULT_DB_PATH
};
