import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLINICAL_BOUNDARY_REPLY,
  parseTodResponse,
  shouldDeclineClinicalRequest,
} from './ollama.mjs';

test('TOD accepts the trained schema and maps it to the existing log fields', () => {
  const data = parseTodResponse(
    JSON.stringify({
      child_name: 'Minh',
      behaviors: [{ type: 'Khóc', count: 2, time: 'lúc chuyển hoạt động' }],
    }),
    'Minh khóc 2 lần lúc chuyển hoạt động.',
  );

  assert.equal(data.source, 'OLLAMA_TOD');
  assert.equal(data.behavior, 'Khóc (2 lần) · lúc chuyển hoạt động');
  assert.equal(data.frequency, 2);
  assert.equal(data.duration_minutes, null);
  assert.equal(data.event_time, 'lúc chuyển hoạt động');
  assert.equal(data.context, 'Minh khóc 2 lần lúc chuyển hoạt động.');
  assert.equal(data.confirmed, false);
});

test('TOD rejects invalid JSON, additional fields, and invalid counts', () => {
  assert.throws(() => parseTodResponse('```json\n{}\n```', 'text'), { code: 'TOD_INVALID_JSON' });
  assert.throws(() => parseTodResponse('{"child_name":null,"behaviors":[],"diagnosis":"x"}', 'text'), { code: 'TOD_INVALID_JSON' });
  assert.throws(() => parseTodResponse('{"child_name":null,"behaviors":[{"type":"Khóc","count":-1,"time":null}]}', 'text'), { code: 'TOD_INVALID_JSON' });
});

test('TOD permits an empty behavior list without inventing observations', () => {
  const data = parseTodResponse('{"child_name":null,"behaviors":[]}', 'Hôm nay mọi thứ bình thường.');
  assert.equal(data.behavior, null);
  assert.deepEqual(data.behaviors, []);
  assert.equal(data.child, 'Minh');
});

test('TOD keeps explicit counts from the parent and drops copied source text as a time', () => {
  const source = 'Hôm nay Minh khóc 2 lần vào lúc chuyển hoạt động.';
  const data = parseTodResponse(
    JSON.stringify({ child_name: 'Minh', behaviors: [{ type: 'Khóc', count: null, time: source }] }),
    source,
  );

  assert.equal(data.frequency, 2);
  assert.equal(data.event_time, null);
  assert.equal(data.behavior, 'Khóc (2 lần)');
});

test('clinical diagnosis and medication requests receive the fixed safe response', () => {
  assert.equal(shouldDeclineClinicalRequest('Bé có phải bị tự kỷ không?'), true);
  assert.equal(shouldDeclineClinicalRequest('Con có tự kỷ không?'), true);
  assert.equal(shouldDeclineClinicalRequest('Does my child have autism?'), true);
  assert.equal(shouldDeclineClinicalRequest('Nên dùng thuốc gì và liều bao nhiêu?'), true);
  assert.equal(shouldDeclineClinicalRequest('Hôm nay Minh chơi xếp hình vui vẻ.'), false);
  assert.match(CLINICAL_BOUNDARY_REPLY, /bác sĩ hoặc chuyên gia/);
});
