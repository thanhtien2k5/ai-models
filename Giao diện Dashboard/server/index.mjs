import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ConversationStore } from './conversations.mjs';
import {
  extractBehavior,
  generateParentReply,
  getOllamaHealth,
  OllamaError,
} from './ollama.mjs';

const HOST = '127.0.0.1';
const PORT = Number(process.env.BACKEND_PORT || 3001);
const MAX_BODY_BYTES = 16 * 1024;
const MAX_INPUT_LENGTH = 2000;
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATA_ROOT = process.env.LOCALAPPDATA || process.env.APPDATA || homedir();
const conversationPath = process.env.CONVERSATION_STORE_PATH || join(DATA_ROOT, 'MinhCompanion', 'conversations.json');
const conversations = new ConversationStore(conversationPath);
const sessionQueues = new Map();

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function withSessionLock(sessionId, task) {
  const previous = sessionQueues.get(sessionId) || Promise.resolve();
  let release;
  const current = new Promise(resolve => { release = resolve; });
  sessionQueues.set(sessionId, current);
  return previous.then(task).finally(() => {
    release();
    if (sessionQueues.get(sessionId) === current) sessionQueues.delete(sessionId);
  });
}

function sendJson(response, status, payload) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(JSON.stringify(payload));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new ApiError(413, 'BODY_TOO_LARGE', 'Nội dung gửi lên vượt quá giới hạn cho phép.'));
        request.resume();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (size > MAX_BODY_BYTES) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new ApiError(400, 'INVALID_JSON', 'Nội dung yêu cầu không phải JSON hợp lệ.'));
      }
    });
    request.on('error', reject);
  });
}

function validateInput(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ApiError(400, 'INVALID_INPUT', `${label} không được để trống.`);
  }
  if (value.length > MAX_INPUT_LENGTH) {
    throw new ApiError(400, 'INPUT_TOO_LONG', `${label} không được vượt quá ${MAX_INPUT_LENGTH} ký tự.`);
  }
  return value.trim();
}

function validateSessionId(value) {
  if (typeof value !== 'string' || !SESSION_ID.test(value)) {
    throw new ApiError(400, 'INVALID_SESSION_ID', 'Phiên hội thoại không hợp lệ.');
  }
  return value;
}

function toClientMessages(messages) {
  return messages.map(({ role, content, createdAt }) => ({ role, text: content, createdAt }));
}

async function handleRequest(request, response) {
  const url = new URL(request.url, 'http://localhost');
  try {
    if (request.method === 'GET' && url.pathname === '/api/health') {
      const health = await getOllamaHealth();
      return sendJson(response, 200, health);
    }

    if (request.method === 'POST' && url.pathname === '/api/tod') {
      if (!request.headers['content-type']?.includes('application/json')) {
        throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Yêu cầu phải có Content-Type: application/json.');
      }
      const body = await readJson(request);
      const text = validateInput(body?.text, 'Lời kể');
      const data = await extractBehavior(text);
      return sendJson(response, 200, { data });
    }

    if (url.pathname === '/api/chat/history' && request.method === 'GET') {
      const sessionId = validateSessionId(url.searchParams.get('sessionId'));
      const messages = await conversations.get(sessionId);
      return sendJson(response, 200, { messages: toClientMessages(messages) });
    }

    if (url.pathname === '/api/chat/history' && request.method === 'DELETE') {
      const sessionId = validateSessionId(url.searchParams.get('sessionId'));
      await conversations.clear(sessionId);
      return sendJson(response, 200, { cleared: true });
    }

    if (request.method === 'POST' && url.pathname === '/api/chat') {
      if (!request.headers['content-type']?.includes('application/json')) {
        throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Yêu cầu phải có Content-Type: application/json.');
      }
      const body = await readJson(request);
      const sessionId = validateSessionId(body?.sessionId);
      const text = validateInput(body?.text, 'Tin nhắn');
      return await withSessionLock(sessionId, async () => {
        const history = await conversations.get(sessionId);
        const answer = await generateParentReply(text, history);
        const messages = await conversations.appendTurn(sessionId, text, answer);
        return sendJson(response, 200, { answer, messages: toClientMessages(messages) });
      });
    }

    return sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Không tìm thấy API này.' } });
  } catch (error) {
    const status = error instanceof ApiError || error instanceof OllamaError ? error.status : 500;
    const code = error.code || 'INTERNAL_ERROR';
    const message = status === 500 ? 'Máy chủ gặp sự cố. Vui lòng thử lại.' : error.message;
    if (status === 500) console.error(`[api] ${code}: ${error.message}`);
    return sendJson(response, status, { error: { code, message } });
  }
}

const server = createServer((request, response) => {
  handleRequest(request, response);
});

server.listen(PORT, HOST, () => {
  console.info(`Minh Companion backend listening on http://${HOST}:${PORT}`);
  console.info(`Conversation history is stored locally at ${conversationPath}`);
});

server.on('error', error => {
  console.error(`Backend startup failed: ${error.message}`);
  process.exitCode = 1;
});
