import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

const MAX_SESSIONS = 100;
const MAX_MESSAGES = 40;

export class ConversationStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.queue = Promise.resolve();
  }

  async #exclusive(task) {
    const result = this.queue.then(task);
    this.queue = result.catch(() => {});
    return result;
  }

  async #read() {
    try {
      const content = await readFile(this.filePath, 'utf8');
      const data = JSON.parse(content);
      if (data?.version !== 1 || !data.conversations || typeof data.conversations !== 'object') {
        throw new Error('Conversation store has an unsupported format.');
      }
      return data;
    } catch (error) {
      if (error.code === 'ENOENT') return { version: 1, conversations: {} };
      throw error;
    }
  }

  async #write(data) {
    await mkdir(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${randomUUID()}.tmp`;
    await writeFile(temporaryPath, JSON.stringify(data), { encoding: 'utf8', mode: 0o600 });
    await rename(temporaryPath, this.filePath);
  }

  async get(sessionId) {
    return this.#exclusive(async () => {
      const data = await this.#read();
      return data.conversations[sessionId]?.messages || [];
    });
  }

  async appendTurn(sessionId, userText, answer) {
    return this.#exclusive(async () => {
      const data = await this.#read();
      const previous = data.conversations[sessionId]?.messages || [];
      const now = new Date().toISOString();
      const messages = [
        ...previous,
        { role: 'user', content: userText, createdAt: now },
        { role: 'assistant', content: answer, createdAt: new Date().toISOString() },
      ].slice(-MAX_MESSAGES);

      data.conversations[sessionId] = { updatedAt: new Date().toISOString(), messages };
      const newest = Object.entries(data.conversations)
        .sort((left, right) => right[1].updatedAt.localeCompare(left[1].updatedAt))
        .slice(0, MAX_SESSIONS);
      data.conversations = Object.fromEntries(newest);
      await this.#write(data);
      return messages;
    });
  }

  async clear(sessionId) {
    return this.#exclusive(async () => {
      const data = await this.#read();
      delete data.conversations[sessionId];
      await this.#write(data);
    });
  }
}
