/**
 * Talks to the AI agent in a test Rancher the way its UI does – through Rancher's proxy, logged in, over the same WebSocket – and
 * prints everything it sends, with times.
 *
 *   ai-agent-chat.ts send  [options] <message>...   one conversation, a message per turn; each waits for the previous answer
 *   ai-agent-chat.ts play  [options] <file|->       many conversations, one after the other, with their mock answers (below)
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
 *
 * `play` takes a JSON list of conversations, each a new chat with an empty llm-mock queue and no earlier sign-in:
 *   [{ "name": "supervisor: cancelled, then another question", "mock": [<llm-mock's answers, in order>], "steps": [<step>…] }]
 * A step is one of:
 *   "text"                                      a message, with the options above
 *   { "prompt": "text", "agent": "rancher", "tags": ["confirmation"], "context": {}, "tools": {}, "stopAfter": 500 }
 *   { "signIn": true }                          opens the address of the last <authentication> as the browser does, follows its
 *                                               redirects back to the AI agent, then sends `authentication_confirmed`. The
 *                                               identity provider must redirect at once, without a page to fill in
 *   { "raw": "authentication_canceled" }        this text as it is; it may have no answer
 *   { "reopen": true }                          closes the connection and opens the same chat again
 *   { "api": "GET /v1/api/chats/{chat}/messages" }   a call to the REST API; {chat} is this conversation
 * One that fails does not stop the others.
 */
import fs from 'node:fs';
import { parseArgs } from 'node:util';

// The test Rancher's certificate is self-signed.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
process.removeAllListeners('warning');

const NAMESPACE = 'cattle-ai-agent-system';
/** How long nothing may come before a turn whose messages are all closed counts as over. */
const QUIET_MS = 500;
/** How long to wait for a first answer to what may have none, e.g. a cancel. */
const SILENCE_MS = 2000;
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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const read = (file: string) => fs.readFileSync(file === '-' ? 0 : required(file, 'a file'), 'utf8');

async function llmMock(token: string, action: 'push' | 'clear', body?: string): Promise<void> {
  const res = await fetch(`${ proxy('llm-mock') }/v1/control/${ action }`, {
    method:  'POST',
    headers: {
      cookie: `R_SESS=${ token }`,
      ...(body ? { 'content-type': 'application/json' } : {})
    },
    body
  });

  if (!res.ok) {
    throw new Error(`llm-mock refused to ${ action }: HTTP ${ res.status } ${ await res.text() }`);
  }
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

interface Turn { prompt: string; agent?: string; tags?: string[]; context?: unknown; tools?: unknown; stopAfter?: number }
type Step = string | Turn | { signIn: true } | { raw: string } | { reopen: true } | { api: string };
interface Conversation { name: string; mock?: unknown[]; steps: Step[] }

/** One conversation. The socket stays open between the turns, like the UI's. */
class Chat {
  readonly #cookies: Map<string, string>;
  #id = values.chat || '';
  #socket!: WebSocket;
  #turn = 0;
  #since = 0;
  #last = 0;
  #received = '';
  #closed = '';
  #signInUrl = '';
  #notify = () => {};

  constructor(token: string) {
    this.#cookies = new Map([['R_SESS', token]]);
  }

  get #cookie(): string {
    return [...this.#cookies].map(([name, value]) => `${ name }=${ value }`).join('; ');
  }

  async open(): Promise<void> {
    const url = `${ proxy('rancher-ai-agent').replace(/^http/, 'ws') }/v1/ws/messages${ this.#id ? `/${ this.#id }` : '' }`;
    // Node's WebSocket (undici) takes headers here; the DOM type does not know them.
    const socket = new WebSocket(url, { headers: { cookie: this.#cookie } } as unknown as string[]);

    this.#socket = socket;
    this.#closed = '';
    this.#start();
    socket.addEventListener('message', ({ data }) => {
      this.#received += data;
      this.#last = Date.now();
      this.#signInUrl = String(data).match(/"url":\s*("[^"]*")(?=.*<\/authentication>)/)?.[1] || this.#signInUrl;
      if (values.json) {
        console.log(JSON.stringify({
          turn: this.#turn,
          ms:   Date.now() - this.#since,
          text: String(data)
        }));
      }
      this.#notify();
    });
    const ended = (why: string) => {
      if (socket === this.#socket) {
        this.#closed ||= why;
        this.#notify();
      }
    };

    socket.addEventListener('close', ({ code, reason }) => ended(`the connection closed (${ code }${ reason ? ` ${ reason }` : '' })`));
    socket.addEventListener('error', () => ended('the connection failed'));

    await this.#until(() => this.#received.includes('</chat-metadata>') || this.#received.includes('</chat-error>'), 'chat metadata');
    // One agent that needs a sign-in asks for it here, before any message.
    await sleep(QUIET_MS);
    await this.#answer(() => !this.#received.includes('<message>'));
    this.#id = this.#received.match(/"chatId":\s*"([^"]+)"/)?.[1] || this.#id;
    if (!values.json) {
      console.log(`chat: ${ this.#id || '?' }\n${ this.#received }\n`);
    }
    if (this.#received.includes('</chat-error>')) {
      throw new Error('the AI agent refused the chat');
    }
  }

  async say({ prompt, agent, tags, context, tools, stopAfter }: Turn): Promise<void> {
    this.#turn++;
    this.#start();
    this.#post({
      prompt,
      agent:   agent ?? values.agent ?? '',
      context: context ?? (values.context ? JSON.parse(values.context) as unknown : {}),
      tags:    tags ?? values.tags?.split(',') ?? [],
      ...(tools || values['ui-tools'] ? { tools: tools ?? JSON.parse(values['ui-tools']!) as unknown } : {})
    });
    if (stopAfter) {
      setTimeout(() => this.#post({
        prompt: '',
        tags:   ['stop']
      }), stopAfter);
    }
    await this.#answer();
    this.#print(prompt);
  }

  async raw(text: string): Promise<void> {
    this.#turn++;
    this.#start();
    this.#socket.send(text);
    await this.#answer(() => !this.#received && Date.now() - this.#since >= SILENCE_MS);
    this.#print(text);
  }

  async signIn(): Promise<void> {
    let url = JSON.parse(required(this.#signInUrl, 'an <authentication> before signIn')) as string;

    for (let hops = 0; hops < 10; hops++) {
      const ours = new URL(url).host === new URL(api).host;
      const res = await fetch(url, {
        redirect: 'manual',
        headers:  ours ? { cookie: this.#cookie } : {}
      });
      const next = res.headers.get('location');

      for (const cookie of ours ? res.headers.getSetCookie() : []) {
        const [, name, value] = cookie.match(/^([^=]+)=([^;]*)/) || [];

        this.#cookies.set(name, value);
      }
      if (!next) {
        if (!res.ok || !new URL(url).pathname.endsWith('/oauth2/callback')) {
          throw new Error(`the sign-in stopped at ${ url.split('?')[0] } (HTTP ${ res.status }):\n${ (await res.text()).slice(0, 500) }`);
        }

        return this.raw('authentication_confirmed');
      }
      url = new URL(next, url).href;
    }
    throw new Error('the sign-in redirects without end');
  }

  async play(step: Step): Promise<void> {
    if (typeof step === 'string') {
      return this.say({ prompt: step });
    }
    if ('prompt' in step) {
      return this.say(step);
    }
    if ('raw' in step) {
      return this.raw(step.raw);
    }
    if ('signIn' in step) {
      return this.signIn();
    }
    if ('reopen' in step) {
      this.close();

      return this.open();
    }
    if ('api' in step) {
      const [method, path] = step.api.replace('{chat}', this.#id).split(' ');

      console.log(`── ${ method } ${ path }`);

      return call(this.#cookies.get('R_SESS')!, `${ proxy('rancher-ai-agent') }${ path }`, method);
    }
    throw new Error(`unknown step ${ JSON.stringify(step) } (see the top of the file)`);
  }

  close(): void {
    this.#socket.close();
  }

  #start(): void {
    this.#received = '';
    this.#since = this.#last = Date.now();
  }

  #post(message: Record<string, unknown>): void {
    this.#socket.send(JSON.stringify(message));
  }

  #print(what: string): void {
    if (!values.json) {
      console.log(`── turn ${ this.#turn }: ${ what }\n${ this.#received || '(no answer)' }\n── ${ this.#last - this.#since } ms\n`);
    }
  }

  /** Waits for the end of an answer, for a request the user has to answer first, or for `nothing`. */
  async #answer(nothing = () => false): Promise<void> {
    const count = (tag: string) => this.#received.split(tag).length - 1;
    const answered = () => (count('</message>') > 0 && count('</message>') >= count('<message>')) ||
      /<\/(authentication|token-refresh)>\s*$/.test(this.#received) || nothing();

    do {
      await this.#until(answered, 'end of the answer (a </message> for every <message>)');
      await sleep(QUIET_MS);
    } while (!answered() || (Date.now() - this.#last < QUIET_MS));
  }

  async #until(done: () => boolean, what: string): Promise<void> {
    const limit = Date.now() + (Number(values.timeout) * 1000);

    while (!done()) {
      if (this.#closed || Date.now() > limit) {
        throw new Error(`${ this.#closed || `no ${ what } after ${ values.timeout } s` }; received so far:\n${ this.#received || '(nothing)' }`);
      }
      await new Promise<void>((resolve) => {
        this.#notify = resolve;
        setTimeout(resolve, 100);
      });
    }
  }
}

async function send(token: string, messages: string[]): Promise<void> {
  const chat = new Chat(token);

  await chat.open();
  for (const [i, prompt] of messages.entries()) {
    await chat.say({
      prompt,
      stopAfter: i === messages.length - 1 ? Number(values['stop-after'] || 0) : 0
    });
  }
  chat.close();
}

async function play(token: string, conversations: Conversation[]): Promise<void> {
  const failed: string[] = [];

  for (const { name, mock = [], steps } of conversations) {
    const chat = new Chat(token);

    console.log(`\n######## ${ name }`);
    try {
      await llmMock(token, 'clear');
      for (const answer of mock) {
        await llmMock(token, 'push', JSON.stringify(answer));
      }
      await chat.open();
      for (const step of steps) {
        await chat.play(step);
      }
    } catch (err) {
      failed.push(name);
      console.log(`✖ ${ (err as Error).message }`);
    }
    chat.close();
  }
  console.log(`\n${ conversations.length } conversations, ${ failed.length } broken off${ failed.map((name) => `\n✖ ${ name }`).join('') }`);
  process.exitCode = failed.length ? 1 : 0;
}

async function main(): Promise<void> {
  const token = await login();

  switch (command) {
    case 'send': return send(token, args.length ? args : [required(undefined, 'a message')]);
    case 'play': return play(token, [JSON.parse(read(args[0])) as Conversation | Conversation[]].flat());
    case 'api': return call(token, `${ proxy('rancher-ai-agent') }${ required(args[1], 'a path') }`, args[0].toUpperCase(), args[2]);
    case 'mock': return call(token, `${ proxy('llm-mock') }/v1/control/push`, 'POST', read(args[0]));
    case 'clear': return call(token, `${ proxy('llm-mock') }/v1/control/clear`, 'POST');
    default: throw new Error('usage: ai-agent-chat.ts send|play|api|mock|clear … (see the top of the file)');
  }
}

main().then(() => process.exit(), (err: Error) => {
  console.error(`✖ ${ err.message }`);
  process.exit(1);
});
