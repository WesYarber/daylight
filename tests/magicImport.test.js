import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daylight-magic-test-'));
process.env.DATA_DIR = tmpDir;

const { parseMagicImportText } = await import('../server/magicImport.js');

test.after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const MEMBERS = [
  { id: 1, name: 'Alex' },
  { id: 2, name: 'Jordan' },
  { id: 3, name: 'Home' }
];

test('parseMagicImportText parses explicit ISO date, time range, and @mentions', () => {
  const result = parseMagicImportText('Dentist 2026-12-20 9:30am - 10:30am @Jordan', MEMBERS);
  assert.equal(result.length, 1);
  assert.equal(result[0].title, 'Dentist');
  assert.equal(result[0].date_start, '2026-12-20');
  assert.equal(result[0].time_start, '09:30');
  assert.equal(result[0].time_end, '10:30');
  assert.equal(result[0].all_day, 0);
  assert.deepEqual(result[0].member_ids, [2]);
});

test('parseMagicImportText defaults end time to +1 hour for single times and all-day when omitted', () => {
  const result = parseMagicImportText(
    '- Church Rehearsal 2026-12-22 6pm @Alex\n• Christmas Eve 2026-12-24 all day',
    MEMBERS
  );
  assert.equal(result.length, 2);

  assert.equal(result[0].title, 'Church Rehearsal');
  assert.equal(result[0].time_start, '18:00');
  assert.equal(result[0].time_end, '19:00');
  assert.equal(result[0].all_day, 0);
  assert.deepEqual(result[0].member_ids, [1]);

  assert.equal(result[1].title, 'Christmas Eve');
  assert.equal(result[1].date_start, '2026-12-24');
  assert.equal(result[1].all_day, 1);
  assert.deepEqual(result[1].member_ids, [1]);
});
