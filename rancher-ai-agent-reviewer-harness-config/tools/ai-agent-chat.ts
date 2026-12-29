/**
 * Talks to the AI agent in a test Rancher the way its UI does – through Rancher's proxy, logged in, over the same WebSocket – and
 * prints everything it sends, with times.
 *
 *   ai-agent-chat.ts send  [options] <message>...   one conversation, a message per turn; each waits for the previous answer
 *   ai-agent-chat.ts api   [options] <METHOD> <path> [body]   a call to its REST API, e.g. GET /v1/api/chats
 *   ai-agent-chat.ts mock  [options] <file|->       queue llm-mock's next answers (its README: POST /v1/control/push)
 *   ai-agent-chat.ts clear [options]                empty llm-mock's queue
 *
 * Options:
 *   --api <url>        the test Rancher (default $TEST_RANCHER_API)
 *   --user <name>      who is logged in (default $TEST_USERNAME); --password <text> (default $TEST_PASSWORD)
 *   --chat <id>        continue that conversation (printed as `chat:` by an earlier call)
 *   --agent <name>     talk to one agent (manual selection); without it the supervisor chooses
 *   --context <json>   the UI context, e.g. '{"cluster":"local","namespace":"default"}'
 *   --ui-tools <json>  the UI tools the client offers, as the UI sends them in `tools`
 *   --tags <a,b>       tags of every message (the UI answers a confirmation with `yes` or `no` and the tag `confirmation`)
 *   --stop-after <ms>  press Stop that long after the last message
 *   --timeout <s>      give up on a turn after that long (default 120)
 *   --json             print the events as JSON lines: { turn, ms, text }
 *
 * A turn is over when every <message> it opened is closed – a plan sends one per step – and nothing more comes.
 * Exit code: 0 when every turn ended that way, 1 otherwise. Whether the answer is right is for the caller to say.
 */
import fs from 'node:fs';
import { parseArgs } from 'node:util';

// The test Rancher's certificate is self-signed.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
process.removeAllListeners('warning');

const NAMESPACE = 'cattle-ai-agent-system';
/** How long nothing may come before a turn whose messages are all closed counts as over. */
const QUIET_MS = 500;
const { values, positionals: [command, ...args] } = parseArgs({
  allowPositionals: true,
  options:          {
    api:          { type: 'string', default: process.env.TEST_RANCHER_API },
    user:         { type: 'string', default: process.env.TEST_USERNAME || 'admin' },
    password:     { type: 'string', default: process.env.TEST_PASSWORD },
    chat:         { type: 'string' },
    agent:        { type: 'string' },
    context:      { type: 'string' },
    'ui-tools':   { type: 'string' },
    tags:         { type: 'string' },
    'stop-after': { type: 'string' },
    timeout:      { type: 'string', default: '120' },
    json:         { type: 'boolean', default: false }
  }
});

function required(value: string | undefined, name: string): string {
  if (!value) {
    throw new Error(`${ name } is required`);
  }

  return value;
}

const api = required(values.api, '--api (or $TEST_RANCHER_API)').replace(/\/$/, '');
const proxy = (service: string) => `${ api }/api/v1/namespaces/${ NAMESPACE }/services/http:${ service }:80/proxy`;

async function login(): Promise<string> {
  const res = await fetch(`${ api }/v3-public/localProviders/local?action=login`, {
    method:  'POST',
    headers: { 'content-type': 'application/json' },
    body:    JSON.stringify({
      username:     values.user,
      password:     required(values.password, '--password (or $TEST_PASSWORD)'),
      responseType: 'token'
    })
  });
  const { token, message } = await res.json() as { token?: string; message?: string };

  if (!token) {
    throw new Error(`login as ${ values.user } failed: ${ message || res.status }`);
  }

  return token;
}

async function call(token: string, url: string, method: string, body?: string): Promise<void> {
  const res = await fetch(url, {
    method,
    headers: {
      cookie: `R_SESS=${ token }`,
      ...(body ? { 'content-type': 'application/json' } : {})
    },
    body
  });
  const text = await res.text();

  console.log(`HTTP ${ res.status }${ text ? `\n${ text }` : '' }`);
  process.exitCode = res.ok ? 0 : 1;
}

/** One conversation. The socket stays open between the turns, like the UI's. */
async function send(token: string, messages: string[]): Promise<void> {
  const url = `${ proxy('rancher-ai-agent').replace(/^http/, 'ws') }/v1/ws/messages${ values.chat ? `/${ values.chat }` : '' }`;
  // Node's WebSocket (undici) takes headers here; the DOM type does not know them.
  const socket = new WebSocket(url, { headers: { cookie: `R_SESS=${ token }` } } as unknown as string[]);
  let turn = 0;
  let since = Date.now();
  let received = '';
  let last = 0;
  let notify = () => {};
  let closed = '';

  socket.addEventListener('message', ({ data }) => {
    received += data;
    last = Date.now();
    if (values.json) {
      console.log(JSON.stringify({
        turn,
        ms:   Date.now() - since,
        text: String(data)
      }));
    }
    notify();
  });
  socket.addEventListener('close', ({ code, reason }) => {
    closed = `the connection closed (${ code }${ reason ? ` ${ reason }` : '' })`;
    notify();
  });
  socket.addEventListener('error', () => {
    closed ||= 'the connection failed';
    notify();
  });

  async function until(done: () => boolean, what: string): Promise<void> {
    const timer = setTimeout(() => {
      closed ||= `no ${ what } after ${ values.timeout } s`;
      notify();
    }, Number(values.timeout) * 1000);

    while (!done() && !closed) {
      await new Promise<void>((resolve) => (notify = resolve));
    }
    clearTimeout(timer);
    if (!done()) {
      throw new Error(`${ closed }; received so far:\n${ received || '(nothing)' }`);
    }
  }
  const post = (message: Record<string, unknown>) => socket.send(JSON.stringify(message));

  await until(() => received.includes('</chat-metadata>') || received.includes('</chat-error>'), 'chat metadata');
  if (!values.json) {
    console.log(`chat: ${ received.match(/"chatId":\s*"([^"]+)"/)?.[1] || values.chat || '?' }\n${ received }\n`);
  }
  if (received.includes('</chat-error>')) {
    throw new Error('the AI agent refused the chat');
  }
  for (const [i, prompt] of messages.entries()) {
    turn = i + 1;
    since = Date.now();
    received = '';
    post({
      prompt,
      agent:   values.agent || '',
      context: values.context ? JSON.parse(values.context) as unknown : {},
      tags:    values.tags?.split(',') || [],
      ...(values['ui-tools'] ? { tools: JSON.parse(values['ui-tools']) as unknown } : {})
    });
    if (values['stop-after'] && turn === messages.length) {
      setTimeout(() => post({
        prompt: '',
        tags:   ['stop']
      }), Number(values['stop-after']));
    }
    const count = (tag: string) => received.split(tag).length - 1;
    const answered = () => count('</message>') > 0 && count('</message>') >= count('<message>');

    do {
      await until(answered, 'end of the answer (a </message> for every <message>)');
      await new Promise((r) => setTimeout(r, QUIET_MS));
    } while (!answered() || Date.now() - last < QUIET_MS);
    if (!values.json) {
      console.log(`── turn ${ turn }: ${ prompt }\n${ received }\n── ${ last - since } ms\n`);
    }
  }
  socket.close();
}

async function main(): Promise<void> {
  const token = await login();

  switch (command) {
    case 'send': return send(token, args.length ? args : [required(undefined, 'a message')]);
    case 'api': return call(token, `${ proxy('rancher-ai-agent') }${ required(args[1], 'a path') }`, args[0].toUpperCase(), args[2]);
    case 'mock': return call(token, `${ proxy('llm-mock') }/v1/control/push`, 'POST', fs.readFileSync(args[0] === '-' ? 0 : required(args[0], 'a file'), 'utf8'));
    case 'clear': return call(token, `${ proxy('llm-mock') }/v1/control/clear`, 'POST');
    default: throw new Error('usage: ai-agent-chat.ts send|api|mock|clear … (see the top of the file)');
  }
}

main().then(() => process.exit(), (err: Error) => {
  console.error(`✖ ${ err.message }`);
  process.exit(1);
});
