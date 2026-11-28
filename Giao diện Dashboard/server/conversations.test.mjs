import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConversationStore } from './conversations.mjs';

test('conversation history persists locally and can be cleared', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'minh-companion-test-'));
  try {
    const store = new ConversationStore(join(directory, 'history.json'));
    const messages = await store.appendTurn('session-a', 'Hôm nay Minh vui.', 'Cảm ơn chị đã chia sẻ.');

    assert.equal(messages.length, 2);
    assert.equal((await store.get('session-a'))[1].content, 'Cảm ơn chị đã chia sẻ.');

    await store.clear('session-a');
    assert.deepEqual(await store.get('session-a'), []);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
