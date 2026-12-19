import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR || path.resolve(__dirname, '../data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const SCREENSAVERS_DIR = path.join(DATA_DIR, 'screensavers');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(SCREENSAVERS_DIR, { recursive: true });

const dbPath = path.join(DATA_DIR, 'daylight.db');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    initial TEXT NOT NULL,
    color_key TEXT NOT NULL DEFAULT 'blue',
    avatar TEXT DEFAULT '',
    stars INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    date_start TEXT NOT NULL,
    date_end TEXT,
    time_start TEXT DEFAULT '',
    time_end TEXT DEFAULT '',
    all_day INTEGER NOT NULL DEFAULT 0,
    member_ids TEXT NOT NULL DEFAULT '[]',
    notes TEXT DEFAULT '',
    location TEXT DEFAULT '',
    source TEXT NOT NULL DEFAULT 'local',
    external_uid TEXT DEFAULT '',
    feed_id INTEGER,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_events_date ON events(date_start);
  CREATE INDEX IF NOT EXISTS idx_events_feed ON events(feed_id);

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    emoji TEXT DEFAULT '✨',
    cadence TEXT NOT NULL DEFAULT 'Daily',
    points INTEGER NOT NULL DEFAULT 5,
    sort_order INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS task_completions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    completed_date TEXT NOT NULL,
    completed_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(task_id, completed_date)
  );

  CREATE TABLE IF NOT EXISTS rewards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    emoji TEXT DEFAULT '🎁',
    cost INTEGER NOT NULL DEFAULT 25,
    description TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS reward_redemptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reward_id INTEGER,
    reward_title TEXT NOT NULL,
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    cost INTEGER NOT NULL,
    redeemed_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS lists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    color_key TEXT NOT NULL DEFAULT 'yellow',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS list_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    emoji TEXT DEFAULT '',
    checked INTEGER NOT NULL DEFAULT 0,
    section TEXT DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS recipes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    emoji TEXT DEFAULT '🍽️',
    category TEXT DEFAULT 'Dinner',
    prep_time TEXT DEFAULT '30 min',
    servings INTEGER DEFAULT 4,
    ingredients TEXT NOT NULL DEFAULT '[]',
    instructions TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS meals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    meal_date TEXT NOT NULL,
    meal_type TEXT NOT NULL,
    title TEXT NOT NULL,
    emoji TEXT DEFAULT '🍽️',
    recipe_id INTEGER REFERENCES recipes(id) ON DELETE SET NULL,
    notes TEXT DEFAULT '',
    UNIQUE(meal_date, meal_type)
  );

  CREATE TABLE IF NOT EXISTS photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    filename TEXT NOT NULL,
    url TEXT NOT NULL,
    title TEXT DEFAULT '',
    category TEXT NOT NULL DEFAULT 'photo',
    in_screensaver INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS ical_feeds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    member_ids TEXT NOT NULL DEFAULT '[]',
    title_mask TEXT DEFAULT '',
    hide_free INTEGER NOT NULL DEFAULT 0,
    hide_all_day INTEGER NOT NULL DEFAULT 0,
    week_only INTEGER NOT NULL DEFAULT 0,
    last_synced TEXT DEFAULT '',
    last_error TEXT DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS cameras (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    snapshot_url TEXT DEFAULT '',
    stream_url TEXT DEFAULT '',
    webrtc_ws_url TEXT DEFAULT '',
    scrypted_id TEXT DEFAULT '',
    provider TEXT DEFAULT 'go2rtc',
    sort_order INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS calendars (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL DEFAULT '#3a88fe',
    enabled INTEGER NOT NULL DEFAULT 1,
    source TEXT NOT NULL DEFAULT 'import'
  );

  CREATE TABLE IF NOT EXISTS caldav_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL DEFAULT 'Apple iCloud',
    server_url TEXT NOT NULL DEFAULT 'https://caldav.icloud.com/',
    username TEXT NOT NULL,
    password TEXT NOT NULL,
    calendar_home_url TEXT DEFAULT '',
    last_synced TEXT DEFAULT '',
    last_error TEXT DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS caldav_calendars (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES caldav_accounts(id) ON DELETE CASCADE,
    href TEXT NOT NULL,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#3a88fe',
    member_ids TEXT NOT NULL DEFAULT '[]',
    enabled INTEGER NOT NULL DEFAULT 1,
    last_synced TEXT DEFAULT '',
    last_error TEXT DEFAULT '',
    UNIQUE(account_id, href)
  );

  CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT DEFAULT '',
    body TEXT NOT NULL,
    color_key TEXT NOT NULL DEFAULT 'yellow',
    author TEXT DEFAULT '',
    pinned INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS countdowns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    target_date TEXT NOT NULL,
    emoji TEXT DEFAULT '🎉',
    color_key TEXT NOT NULL DEFAULT 'blue',
    repeat_yearly INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
`);

// Safe migrations for existing databases
const safeAlter = (sql) => {
  try {
    db.exec(sql);
  } catch {
    // column already exists
  }
};
safeAlter("ALTER TABLE events ADD COLUMN week_only INTEGER NOT NULL DEFAULT 0;");
safeAlter("ALTER TABLE events ADD COLUMN calendar_name TEXT DEFAULT '';");
safeAlter("ALTER TABLE events ADD COLUMN calendar_color TEXT DEFAULT '';");
safeAlter("ALTER TABLE events ADD COLUMN caldav_calendar_id INTEGER;");
safeAlter("ALTER TABLE countdowns ADD COLUMN repeat_yearly INTEGER NOT NULL DEFAULT 0;");
try {
  db.exec("UPDATE countdowns SET repeat_yearly = 1 WHERE LOWER(title) LIKE '%christmas%' AND repeat_yearly = 0;");
} catch {
  // ignore
}
safeAlter("ALTER TABLE ical_feeds ADD COLUMN title_mask TEXT DEFAULT '';");
safeAlter("ALTER TABLE ical_feeds ADD COLUMN hide_free INTEGER NOT NULL DEFAULT 0;");
safeAlter("ALTER TABLE ical_feeds ADD COLUMN hide_all_day INTEGER NOT NULL DEFAULT 0;");
safeAlter("ALTER TABLE ical_feeds ADD COLUMN week_only INTEGER NOT NULL DEFAULT 0;");
safeAlter("ALTER TABLE ical_feeds ADD COLUMN color TEXT DEFAULT '#3a88fe';");
safeAlter("ALTER TABLE cameras ADD COLUMN webrtc_ws_url TEXT DEFAULT '';");
safeAlter("ALTER TABLE cameras ADD COLUMN scrypted_id TEXT DEFAULT '';");

// Photo albums, per-display profiles, and presence reports
db.exec(`
  CREATE TABLE IF NOT EXISTS albums (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS album_photos (
    album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
    photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (album_id, photo_id)
  );

  CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    profile TEXT NOT NULL DEFAULT '{}',
    user_agent TEXT DEFAULT '',
    last_seen TEXT DEFAULT CURRENT_TIMESTAMP,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS presence_reports (
    who TEXT PRIMARY KEY,
    state TEXT NOT NULL,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS auth_sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    device_id TEXT DEFAULT '',
    label TEXT NOT NULL DEFAULT 'Device',
    user_agent TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    last_used_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS auth_pairing_requests (
    code TEXT PRIMARY KEY,
    secret_hash TEXT NOT NULL,
    device_id TEXT DEFAULT '',
    label TEXT NOT NULL DEFAULT 'New Display',
    user_agent TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    approved_session_token TEXT DEFAULT '',
    expires_at INTEGER NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
`);

export function localDateStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function getSettingsMap() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

export function setSetting(key, value) {
  db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, String(value));
}

export function ensureDefaultSettings() {
  const defaults = {
    householdName: 'Home Calendar',
    timeFormat: '12h',
    weatherLocation: 'Austin, TX',
    weatherLat: '30.2672',
    weatherLon: '-97.7431',
    weatherUnit: 'F',
    theme: 'daylight-classic',
    screensaverIdleMinutes: '5',
    screensaverIntervalSeconds: '15',
    screensaverShowClock: 'true',
    weekStartsOn: '0',
    eventColorMode: 'member',
    hiddenTabs: '[]',
    doorbellPopupEnabled: 'true',
    doorbellMotionPopupEnabled: 'false',
    doorbellMotionCooldownSec: '180',
    doorbellAutoDismissSec: '35',
    showDashboardCountdowns: 'true',
    showSolarTester: 'false',
    dashboardLayout: '',
    screensaverSource: 'selected',
    haUrl: '',
    haToken: '',
    homeEntities: '[]',
    presenceEnabled: 'false',
    presenceEntities: '[]',
    presenceOverride: 'auto',
    presenceAwayDelayMin: '10',
    presenceWakeEntities: '[]',
    presenceWakeHoldMin: '15',
    seeded: 'false'
  };
  const insert = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(defaults)) {
    insert.run(k, v);
  }
}

export function syncBundledScreensavers() {
  if (!fs.existsSync(SCREENSAVERS_DIR)) return;
  const files = fs.readdirSync(SCREENSAVERS_DIR).filter((f) => /\.(png|jpe?g|webp)$/i.test(f));
  const existsStmt = db.prepare('SELECT id FROM photos WHERE url = ?');
  const insertStmt = db.prepare(
    'INSERT INTO photos (filename, url, title, category, in_screensaver) VALUES (?, ?, ?, ?, 1)'
  );
  for (const file of files) {
    const url = `/screensavers/${file}`;
    if (!existsStmt.get(url)) {
      const title = file
        .replace(/\.[^.]+$/, '')
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());
      insertStmt.run(file, url, title, 'art');
    }
  }
}

export function seedDemoData() {
  ensureDefaultSettings();
  const memberCount = db.prepare('SELECT COUNT(*) as c FROM members').get().c;
  if (memberCount > 0) {
    syncBundledScreensavers();
    return;
  }

  const today = new Date();
  const sunday = addDays(today, -today.getDay());
  const day = (offset) => localDateStr(addDays(sunday, offset));
  const todayStr = localDateStr(today);

  // 1. Family Members (matching Daylight color palette)
  const insertMember = db.prepare(
    'INSERT INTO members (name, initial, color_key, avatar, stars, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const members = [
    ['Alex', 'A', 'purple', '', 55, 0],
    ['Brian', 'B', 'green', '', 35, 1],
    ['Dad', 'D', 'blue', '', 40, 2],
    ['Mom', 'M', 'coral', '', 85, 3],
    ['Theresa', 'T', 'yellow', '', 45, 4]
  ];
  const ids = {};
  for (const m of members) {
    const res = insertMember.run(...m);
    ids[m[0]] = Number(res.lastInsertRowid);
  }

  // 2. Calendar Events across current week + next week (including multi-member diagonal stripe events!)
  const insertEvent = db.prepare(`
    INSERT INTO events (title, date_start, date_end, time_start, time_end, all_day, member_ids, notes, location)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const sampleEvents = [
    // Sunday
    ['Visit Grandma', day(0), day(0), '09:00', '11:00', 0, [ids.Brian, ids.Dad, ids.Theresa], 'Bring banana bread', 'Grandma\'s House'],
    ['Lunch Prep', day(0), day(0), '11:00', '12:00', 0, [ids.Alex, ids.Brian, ids.Dad, ids.Mom, ids.Theresa], 'Pack lunches for the week', 'Kitchen'],
    ['Sleepunder w/ Jennie', day(0), day(0), '14:00', '20:00', 0, [ids.Alex], 'Bring pajamas and board games', 'Jennie\'s House'],
    // Monday
    ['Read for 30 minutes', day(1), day(1), '08:00', '08:30', 0, [ids.Alex], 'Library chapter book', 'Home'],
    ['Car mechanic', day(1), day(1), '09:00', '10:30', 0, [ids.Dad], 'Oil change & tire rotation', 'Main St Auto'],
    ['Crushers Soccer Practice', day(1), day(1), '16:00', '18:00', 0, [ids.Alex, ids.Brian, ids.Dad], 'Field 4 — bring cleats & water', 'Westside Park'],
    // Tuesday
    ['Luna vet checkup', day(2), day(2), '08:30', '10:00', 0, [ids.Mom], 'Annual vaccines', 'Oak Creek Vet'],
    ['Spanish Final!', day(2), day(2), '10:00', '11:00', 0, [ids.Alex], 'Review flashcards', 'School'],
    ['Math tutor', day(2), day(2), '18:00', '19:00', 0, [ids.Theresa], 'Algebra chapter 7', 'Library'],
    // Wednesday
    ['Painting class', day(3), day(3), '10:00', '11:00', 0, [ids.Mom], 'Watercolors studio', 'Community Art Center'],
    ['Crushers Game', day(3), day(3), '10:30', '12:30', 0, [ids.Dad], 'Bring orange slices', 'North Field'],
    ['Read for 30 minutes', day(3), day(3), '13:00', '13:30', 0, [ids.Alex], '', 'Home'],
    ['Cook dinner', day(3), day(3), '17:00', '18:00', 0, [ids.Mom], 'Taco night prep', 'Kitchen'],
    // Thursday
    ['Doc Appt', day(4), day(4), '12:00', '13:00', 0, [ids.Mom], 'Annual physical', 'Downtown Clinic'],
    ['Spanish class', day(4), day(4), '17:00', '18:00', 0, [ids.Theresa], '', 'Room 204'],
    ['Last Swim Practice!', day(4), day(4), '18:00', '19:00', 0, [ids.Alex], 'Pool lane 3', 'Aquatic Center'],
    ['Grocery shopping', day(4), day(4), '18:00', '19:00', 0, [ids.Brian], 'Check Grocery List tab', 'Trader Joe\'s'],
    // Friday
    ['Family Game Night', day(5), day(5), '', '', 1, [ids.Alex, ids.Brian, ids.Dad, ids.Mom, ids.Theresa], 'Pizza + Ticket to Ride', 'Living Room'],
    ['Ice Cream Social', day(5), day(5), '14:00', '17:00', 0, [ids.Theresa], 'Bring waffle cones', 'School Courtyard'],
    // Saturday
    ['Summerfest', day(6), day(6), '11:00', '15:00', 0, [ids.Brian], 'Live music & food trucks', 'Central Park'],
    ['Family Dinner', day(6), day(6), '17:30', '19:00', 0, [ids.Alex, ids.Brian, ids.Dad, ids.Mom, ids.Theresa], 'Homemade pasta night', 'Dining Room'],
    // Next week preview
    ['Dentist Checkup', day(8), day(8), '09:30', '10:30', 0, [ids.Alex, ids.Theresa], '', 'Smile Dental'],
    ['Piano Recital', day(10), day(10), '16:00', '17:30', 0, [ids.Mom, ids.Dad, ids.Theresa], 'Dress nicely', 'Recital Hall']
  ];

  for (const e of sampleEvents) {
    insertEvent.run(e[0], e[1], e[2], e[3], e[4], e[5], JSON.stringify(e[6]), e[7], e[8]);
  }

  // 3. Tasks (Chore Chart)
  const insertTask = db.prepare(
    'INSERT INTO tasks (member_id, title, emoji, cadence, points, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const insertCompletion = db.prepare(
    'INSERT OR IGNORE INTO task_completions (task_id, completed_date) VALUES (?, ?)'
  );

  const sampleTasks = [
    [ids.Alex, 'Homework', '📚', 'Daily', 10, 0, false],
    [ids.Alex, 'Walk Dog', '🐕', 'Daily', 10, 1, true],
    [ids.Alex, 'Put Away Laundry', '🧺', 'Daily', 5, 2, true],
    [ids.Alex, 'Get Mail', '📬', 'Daily', 5, 3, true],

    [ids.Brian, 'Set Table', '🍽️', 'Daily', 5, 0, false],
    [ids.Brian, 'Practice Piano', '🎹', 'Daily', 10, 1, false],
    [ids.Brian, 'Feed Whiskers', '🐱', 'Daily', 5, 2, true],

    [ids.Dad, 'Load Dishwasher', '🫧', 'Daily', 10, 0, false],
    [ids.Dad, 'Take Out Trash & Recycling', '🗑️', 'Daily', 5, 1, false],
    [ids.Dad, 'Clean Litter Box', '🐾', 'Daily', 10, 2, true],
    [ids.Dad, 'Clean Bathrooms', '🧼', 'Weekly', 5, 3, true],

    [ids.Mom, 'Water Plants', '🪴', 'Daily', 5, 0, true],
    [ids.Mom, 'Pack Lunches', '🥪', 'Daily', 10, 1, true],
    [ids.Mom, 'Sweep + Vacuum', '🧹', 'Daily', 10, 2, true],
    [ids.Mom, 'Laundry', '👕', 'Daily', 10, 3, true],

    [ids.Theresa, 'Make Bed', '🛏️', 'Morning', 5, 0, true],
    [ids.Theresa, 'Read 20 Minutes', '📖', 'Daily', 10, 1, true],
    [ids.Theresa, 'Tidy Desk', '✏️', 'Evening', 5, 2, false]
  ];

  for (const t of sampleTasks) {
    const res = insertTask.run(t[0], t[1], t[2], t[3], t[4], t[5]);
    if (t[6]) {
      insertCompletion.run(Number(res.lastInsertRowid), todayStr);
    }
  }

  // 4. Rewards
  const insertReward = db.prepare(
    'INSERT INTO rewards (title, emoji, cost, description) VALUES (?, ?, ?, ?)'
  );
  const sampleRewards = [
    ['30 Min Extra Screen Time', '🎮', 25, 'Bonus video game or tablet time'],
    ['Pick Friday Night Movie', '🎬', 30, 'Full control of the family movie pick'],
    ['Stay Up 30 Min Past Bedtime', '🌙', 35, 'Valid on Friday or Saturday night'],
    ['Pick Family Dinner Menu', '🍕', 40, 'Choose takeout or favorite home-cooked meal'],
    ['Ice Cream Outing', '🍦', 50, 'Trip to the local scoop shop'],
    ['Skip One Chore Pass', '🎟️', 60, 'Trade in to skip any single daily chore']
  ];
  for (const r of sampleRewards) insertReward.run(...r);

  // 5. Lists (matching the exact Lists reference screenshot!)
  const insertList = db.prepare('INSERT INTO lists (title, color_key, sort_order) VALUES (?, ?, ?)');
  const insertListItem = db.prepare(
    'INSERT INTO list_items (list_id, text, emoji, checked, section, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
  );

  const sampleLists = [
    {
      title: 'Grocery List',
      color: 'yellow',
      items: [
        ['Eggs', '🥚', 0],
        ['Milk', '🥛', 0],
        ['Bread', '🍞', 0],
        ['Apples', '🍎', 0],
        ['Lettuce', '🥬', 0],
        ['Hot Sauce', '🌶️', 0],
        ['Cookies', '🍪', 0],
        ['Avocados', '🥑', 1]
      ]
    },
    {
      title: 'Packing List',
      color: 'coral',
      items: [
        ['Shirts x5', '', 0],
        ['Jeans x2', '', 0],
        ['Undies x7', '', 0],
        ['Swimsuits x3', '', 0],
        ['Towel x2', '', 0],
        ['Sunscreen', '', 0],
        ['Aloe', '', 0],
        ['Shorts', '', 0],
        ['Dress x2', '', 0]
      ]
    },
    {
      title: 'To-Do',
      color: 'purple',
      items: [
        ['Pack for trip', '', 0],
        ['Pet sitter (Allie?)', '', 0],
        ['Stop mail', '', 0],
        ['Copy of keys', '', 0],
        ['Set up sprinklers', '', 0],
        ['Clean out fridge', '', 0]
      ]
    },
    {
      title: 'Travel Bucket List',
      color: 'teal',
      items: [
        ['Japan', '🇯🇵', 0],
        ['Ireland', '🇮🇪', 0],
        ['Croatia', '🇭🇷', 0],
        ['Spain', '🇪🇸', 0],
        ['Costa Rica', '🇨🇷', 0],
        ['Easter Island', '🗿', 0],
        ['Galapagos Islands', '🐢', 0],
        ['Greece', '🇬🇷', 0],
        ['Albania', '🇦🇱', 0]
      ]
    }
  ];

  sampleLists.forEach((l, li) => {
    const res = insertList.run(l.title, l.color, li);
    const listId = Number(res.lastInsertRowid);
    l.items.forEach((item, ii) => {
      insertListItem.run(listId, item[0], item[1], item[2], '', ii);
    });
  });

  // 6. Recipes
  const insertRecipe = db.prepare(`
    INSERT INTO recipes (title, emoji, category, prep_time, servings, ingredients, instructions)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const sampleRecipes = [
    [
      'Street Tacos',
      '🌮',
      'Dinner',
      '25 min',
      5,
      ['Corn tortillas', '1.5 lb flank steak or chicken', 'Fresh cilantro', 'White onion', 'Limes', 'Salsa verde', 'Avocados'],
      'Season meat with cumin, garlic, and lime juice. Sear on high heat for 4 min per side, rest, and dice. Warm tortillas and serve with chopped onion, cilantro, and salsa.'
    ],
    [
      'Homemade Margherita Pizza',
      '🍕',
      'Dinner',
      '35 min',
      5,
      ['Pizza dough', 'San Marzano tomato sauce', 'Fresh mozzarella', 'Fresh basil leaves', 'Olive oil'],
      'Preheat oven with baking stone to 475°F. Stretch dough, spread sauce lightly, top with sliced mozzarella, and bake 10-12 minutes. Finish with fresh basil and olive oil.'
    ],
    [
      'Weeknight Spaghetti Bolognese',
      '🍝',
      'Dinner',
      '30 min',
      6,
      ['Spaghetti pasta', '1 lb ground beef', 'Marinara sauce', 'Garlic cloves', 'Parmesan cheese', 'Italian seasoning'],
      'Brown ground beef with minced garlic. Stir in marinara and simmer 15 minutes. Cook spaghetti al dente, toss together, and top with grated parmesan.'
    ],
    [
      'Sheet Pan Lemon Salmon',
      '🐟',
      'Dinner',
      '25 min',
      4,
      ['4 salmon fillets', 'Asparagus bunch', 'Baby potatoes', 'Lemon', 'Olive oil', 'Dill'],
      'Roast halved baby potatoes at 400°F for 15 min. Add salmon and asparagus to sheet pan, drizzle with olive oil and lemon, roast another 12 minutes.'
    ],
    [
      'Berry Yogurt Parfaits',
      '🫐',
      'Breakfast',
      '10 min',
      4,
      ['Greek yogurt', 'Blueberries', 'Strawberries', 'Honey granola', 'Maple syrup'],
      'Layer Greek yogurt, fresh berries, and crunchy granola in bowls. Drizzle with maple syrup.'
    ],
    [
      'Crispy Chicken Caesar Wraps',
      '🌯',
      'Lunch',
      '15 min',
      4,
      ['Large flour tortillas', 'Grilled chicken breast', 'Romaine lettuce', 'Parmesan cheese', 'Caesar dressing'],
      'Toss chopped romaine with Caesar dressing and parmesan. Fill tortillas with sliced chicken and salad, roll tightly, and toast seam-side down.'
    ]
  ];

  const recipeIds = {};
  for (const r of sampleRecipes) {
    const res = insertRecipe.run(r[0], r[1], r[2], r[3], r[4], JSON.stringify(r[5]), r[6]);
    recipeIds[r[0]] = Number(res.lastInsertRowid);
  }

  // 7. Weekly Meal Plan
  const insertMeal = db.prepare(`
    INSERT OR IGNORE INTO meals (meal_date, meal_type, title, emoji, recipe_id, notes)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const sampleMeals = [
    [day(0), 'breakfast', 'Blueberry Pancakes', '🥞', null, 'With maple syrup'],
    [day(0), 'dinner', 'Sunday Roast Chicken', '🍗', null, 'With roasted veggies'],
    [day(1), 'breakfast', 'Berry Yogurt Parfaits', '🫐', recipeIds['Berry Yogurt Parfaits'], ''],
    [day(1), 'lunch', 'Turkey & Cheese Sandwiches', '🥪', null, ''],
    [day(1), 'dinner', 'Weeknight Spaghetti', '🍝', recipeIds['Weeknight Spaghetti Bolognese'], ''],
    [day(2), 'dinner', 'Sheet Pan Lemon Salmon', '🐟', recipeIds['Sheet Pan Lemon Salmon'], ''],
    [day(3), 'lunch', 'Chicken Caesar Wraps', '🌯', recipeIds['Crispy Chicken Caesar Wraps'], ''],
    [day(3), 'dinner', 'Street Tacos', '🌮', recipeIds['Street Tacos'], ''],
    [day(4), 'dinner', 'Tacos Leftover Bowls', '🥗', null, 'Add cilantro lime rice'],
    [day(5), 'dinner', 'Margherita Pizza', '🍕', recipeIds['Homemade Margherita Pizza'], 'Movie night!'],
    [day(6), 'breakfast', 'Scrambled Eggs & Toast', '🍳', null, ''],
    [day(6), 'dinner', 'Homemade Pasta Night', '🍝', recipeIds['Weeknight Spaghetti Bolognese'], 'Family dinner']
  ];
  for (const m of sampleMeals) insertMeal.run(...m);

  setSetting('seeded', 'true');
  syncBundledScreensavers();
}

export function clearAllData() {
  db.exec(`
    DELETE FROM task_completions;
    DELETE FROM tasks;
    DELETE FROM reward_redemptions;
    DELETE FROM rewards;
    DELETE FROM list_items;
    DELETE FROM lists;
    DELETE FROM meals;
    DELETE FROM recipes;
    DELETE FROM events;
    DELETE FROM ical_feeds;
    DELETE FROM members;
  `);
}
