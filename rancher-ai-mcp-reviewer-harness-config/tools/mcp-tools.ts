/**
 * Runs the MCP server of a rancher-ai-mcp checkout and uses its tools the way the Rancher AI agent does: over HTTP, with
 * the token of a user of a test Rancher. The server is built from the checkout as it is, so changed code is what runs.
 *
 *   mcp-tools.ts list [name...]          what the model receives: each tool with its size, and what the agent, the UI or a
 *                                        provider would stumble on. Needs no Rancher
 *   mcp-tools.ts call <tool> [<json>|-]  call one tool with these arguments; a `…Plan` answer is also checked against what
 *                                        the agent accepts. Exit code 1 when the tool answers an error
 *   mcp-tools.ts user <name> [role...]   create a user of the test Rancher (same password) with these global roles
 *                                        (default `user`, a standard user), to call tools as somebody who is not an admin
 *
 * Options:
 *   --dir <checkout>     whose server to run (default the current directory), e.g. a worktree of main to compare with
 *   --against <checkout> list: only what differs from that checkout's tools
 *   --agent <folder>     list: a checkout of rancher-ai-agent, to know which tools it asks the user to confirm
 *   --json               list: the whole definitions; call: the raw result
 *   --api <url>          the test Rancher (default $TEST_RANCHER_API)
 *   --user <name>        whose token is used (default $TEST_USERNAME); --password <text> (default $TEST_PASSWORD)
 *   --read-only          start the server with --read-only
 *   --stdio              talk over stdin/stdout, as a local MCP client does, instead of HTTP
 *   --log                print the server's log (debug level)
 *   --timeout <s>        give up on a call after that long (default 120)
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { parseArgs } from 'node:util';

// The test Rancher's certificate is self-signed.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
process.removeAllListeners('warning');

type Json = Record<string, unknown>;
interface Schema { type?: string | string[]; description?: string; properties?: Record<string, Schema | boolean>; items?: Schema | boolean; required?: string[]; additionalProperties?: unknown }
interface Tool { name: string; description?: string; inputSchema: Schema; _meta?: Json }
interface CallResult { isError?: boolean; content: { type: string; text?: string }[] }
interface Reply { id?: number; result?: unknown; error?: { message: string } }

const { values, positionals: [command, ...args] } = parseArgs({
  allowPositionals: true,
  options:          {
    dir:         { type: 'string', default: '.' },
    against:     { type: 'string' },
    agent:       { type: 'string' },
    json:        { type: 'boolean', default: false },
    api:         { type: 'string', default: process.env.TEST_RANCHER_API },
    user:        { type: 'string', default: process.env.TEST_USERNAME || 'admin' },
    password:    { type: 'string', default: process.env.TEST_PASSWORD },
    'read-only': { type: 'boolean', default: false },
    stdio:       { type: 'boolean', default: false },
    log:         { type: 'boolean', default: false },
    timeout:     { type: 'string', default: '120' }
  }
});
const USAGE = 'usage: mcp-tools.ts list|call|user … (see the top of the file)';
/** Rough, but the same for every tool: enough to compare. */
const tokens = (text: string) => Math.round(text.length / 4);

function required(value: string | undefined, name: string): string {
  if (!value) {
    throw new Error(`${ name } is required`);
  }

  return value;
}

/** Go's own cache makes a second build of the same code take about a second. */
function build(dir: string): string {
  const src = path.resolve(dir);
  const out = path.join(os.homedir(), '.cache', 'mcp-tools', createHash('sha256').update(src).digest('hex').slice(0, 12));

  if (!fs.existsSync(path.join(src, 'go.mod'))) {
    throw new Error(`${ src } is not a checkout of rancher-ai-mcp`);
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const { status, stderr } = spawnSync('go', ['build', '-o', `${ out }.${ process.pid }`, '.'], {
    cwd:      src,
    encoding: 'utf8',
    env:      { ...process.env, PATH: `${ path.join(os.homedir(), '.local', 'bin') }:${ process.env.PATH }` }
  });

  if (status !== 0) {
    throw new Error(`the server does not build:\n${ stderr }`);
  }
  fs.renameSync(`${ out }.${ process.pid }`, out);

  return out;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;

      s.close(() => resolve(port));
    });
  });
}

/** One running server and a session with it. */
class Server {
  #child: ChildProcess;
  #port: number;
  #token: string;
  #log = '';
  #session = '';
  #id = 0;
  #waiting = new Map<number, (reply: Reply) => void>();

  private constructor(child: ChildProcess, port: number, token: string) {
    this.#child = child;
    this.#port = port;
    this.#token = token;
    child.stderr!.on('data', (d) => {
      this.#log += d;
      if (values.log) {
        process.stderr.write(d);
      }
    });
    if (!port) {
      readline.createInterface({ input: child.stdout! }).on('line', (line) => {
        const reply = JSON.parse(line) as Reply;

        this.#waiting.get(reply.id!)?.(reply);
      });
    }
  }

  static async start(dir: string, api: string, token: string): Promise<Server> {
    const binary = build(dir);
    const port = values.stdio ? 0 : await freePort();
    // Never the cluster this may run in: only the test Rancher.
    const { KUBERNETES_SERVICE_HOST: _host, KUBERNETES_SERVICE_PORT: _port, ...env } = process.env;
    const child = spawn(binary, [
      'serve', '--insecure', ...(values.log ? ['--log-level', 'debug'] : []), ...(values['read-only'] ? ['--read-only'] : []),
      ...(port ? ['--port', String(port)] : ['--stdio'])
    ], {
      env: {
        ...env,
        RANCHER_URL:   api,
        RANCHER_TOKEN: token
      }
    });
    const server = new Server(child, port, token);

    try {
      await server.#connect();
    } catch (e) {
      server.stop();
      throw new Error(`the server did not start: ${ (e as Error).message }\n${ server.#log }`);
    }

    return server;
  }

  async #connect(): Promise<void> {
    for (let i = 0; this.#port && i < 100; i++) {
      if (this.#child.exitCode !== null) {
        throw new Error(`it exited with ${ this.#child.exitCode }`);
      }
      const up = await new Promise((resolve) => {
        const s = net.connect(this.#port, '127.0.0.1', () => resolve(true)).on('error', () => resolve(false));

        s.on('connect', () => s.end());
      });

      if (up) {
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    await this.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities:    {},
      clientInfo:      {
        name:    'mcp-tools',
        version: '1.0.0'
      }
    });
    await this.#send({
      jsonrpc: '2.0',
      method:  'notifications/initialized'
    });
  }

  async #send(message: Json): Promise<Reply | null> {
    if (!this.#port) {
      this.#child.stdin!.write(`${ JSON.stringify(message) }\n`);

      return null;
    }
    const res = await fetch(`http://127.0.0.1:${ this.#port }/`, {
      method:  'POST',
      headers: {
        'content-type': 'application/json',
        accept:         'application/json, text/event-stream',
        R_token:        this.#token,
        ...(this.#session ? { 'mcp-session-id': this.#session } : {})
      },
      body:   JSON.stringify(message),
      signal: AbortSignal.timeout(Number(values.timeout) * 1000)
    });
    const text = await res.text();

    this.#session ||= res.headers.get('mcp-session-id') || '';
    if (!res.ok) {
      throw new Error(`HTTP ${ res.status }: ${ text.trim() }`);
    }
    const data = res.headers.get('content-type')?.includes('event-stream') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)) : [text];

    return data.filter((d) => d.trim()).map((d) => JSON.parse(d) as Reply).find((m) => m.id === message.id) || null;
  }

  async request<T>(method: string, params: Json = {}): Promise<T> {
    const id = ++this.#id;
    const message = {
      jsonrpc: '2.0',
      id,
      method,
      params
    };
    let reply: Reply | null;

    if (this.#port) {
      reply = await this.#send(message);
    } else {
      reply = await new Promise<Reply>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`no answer after ${ values.timeout } s`)), Number(values.timeout) * 1000);

        this.#child.once('exit', (code) => reject(new Error(`it exited with ${ code }`)));
        this.#waiting.set(id, (r) => {
          clearTimeout(timer);
          resolve(r);
        });
        void this.#send(message);
      });
    }
    if (!reply || reply.error) {
      throw new Error(reply?.error?.message || `no answer to ${ method }`);
    }

    return reply.result as T;
  }

  async tools(): Promise<Tool[]> {
    const all: Tool[] = [];
    let cursor: string | undefined;

    do {
      const page = await this.request<{ tools: Tool[]; nextCursor?: string }>('tools/list', cursor ? { cursor } : {});

      all.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor);

    return all;
  }

  stop(): void {
    this.#child.removeAllListeners('exit');
    this.#child.kill();
  }
}

async function using<T>(dir: string, api: string, token: string, run: (server: Server) => Promise<T>): Promise<T> {
  const server = await Server.start(dir, api, token);

  try {
    return await run(server);
  } finally {
    server.stop();
  }
}

// ── list ───────────────────────────────────────────────────────────────────────────────────────

/** What strict providers (OpenAI, Gemini…) have rejected in a function's parameters, and what the model has to guess. */
function schemaProblems(schema: Schema | boolean, at: string): string[] {
  if (typeof schema === 'boolean') {
    return [`${ at }: a boolean instead of a schema (strict providers reject it)`];
  }
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];

  return [
    ...(Array.isArray(schema.type) ? [`${ at }: "type" is a list, ${ JSON.stringify(schema.type) } (a strict provider may reject it)`] : []),
    ...(types.includes('object') && !schema.properties && !schema.additionalProperties ? [`${ at }: an object without "properties" (a strict provider may reject it)`] : []),
    ...(types.includes('array') && !schema.items ? [`${ at }: an array without "items" (a strict provider may reject it)`] : []),
    ...Object.entries(schema.properties || {}).flatMap(([key, value]) => [
      ...(typeof value === 'object' && !value.description ? [`${ at }.${ key }: no description`] : []),
      ...schemaProblems(value, `${ at }.${ key }`)
    ]),
    ...(schema.items === undefined ? [] : schemaProblems(schema.items, `${ at }[]`))
  ];
}

/** The tools the agent's built-in configurations list in `humanValidationTools`; null without `--agent`. */
function confirmedByAgent(): string[] | null {
  if (!values.agent) {
    return null;
  }
  const loader = fs.readFileSync(path.join(values.agent, 'app', 'services', 'agent', 'loader.py'), 'utf8');

  return [...loader.matchAll(/"humanValidationTools": \[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/"(\w+)"/g)].map((n) => n[1]));
}

function problems(tool: Tool, all: Tool[], readOnly: Set<string>, confirmed: string[] | null): string[] {
  const writes = !readOnly.has(tool.name) && !tool.name.endsWith('Plan');
  const asks = tool._meta?.requiresHumanValidation === true || confirmed?.includes(tool.name);

  return [
    ...(tool._meta?.toolset ? [] : ['no `toolset` in _meta: no agent gets this tool']),
    ...(tool.description?.trim() ? [] : ['no description']),
    ...(writes && !all.some((t) => t.name === `${ tool.name }Plan`) ? [`it writes and has no ${ tool.name }Plan: the user confirms without seeing what changes`] : []),
    ...(writes && !asks ? [`it writes and is not marked \`requiresHumanValidation\`${ confirmed ? ', nor in the agent\'s humanValidationTools: it runs WITHOUT asking the user' : ': it runs without asking, unless the agent lists it (check with --agent)' }`] : []),
    ...schemaProblems(tool.inputSchema, 'input')
  ];
}

const definition = ({ name, description, inputSchema }: Tool) => JSON.stringify({
  name,
  description,
  inputSchema
});

async function list(names: string[]): Promise<void> {
  // Listing the tools calls nothing: any address will do.
  const from = (dir: string) => using(dir, 'https://127.0.0.1:1', 'none', (s) => s.tools());
  const all = await from(values.dir);
  const wanted = values['read-only'];

  values['read-only'] = true;
  const readOnly = new Set((await from(values.dir)).map((t) => t.name));

  values['read-only'] = wanted;
  const before = values.against ? await from(values.against) : null;
  const same = (t: Tool) => before?.some((b) => JSON.stringify(b) === JSON.stringify(t));
  const confirmed = confirmedByAgent();
  const shown = all.filter((t) => (names.length ? names.includes(t.name) : !same(t)));

  if (values.json) {
    console.log(JSON.stringify(shown, null, 2));

    return;
  }
  for (const t of shown) {
    const old = before?.find((b) => b.name === t.name);
    const size = tokens(definition(t));
    const label = before ? (old ? `changed, was ~${ tokens(definition(old)) }` : 'new') : '';

    console.log(`${ t.name } [${ t._meta?.toolset ?? '?' }] ${ readOnly.has(t.name) ? 'read-only' : 'write' } ~${ size } tokens (description ~${ tokens(t.description || '') })${ label ? ` ${ label }` : '' }`);
    for (const p of problems(t, all, readOnly, confirmed)) {
      console.log(`  ! ${ p }`);
    }
  }
  for (const b of before || []) {
    if (!all.some((t) => t.name === b.name)) {
      console.log(`${ b.name } [${ b._meta?.toolset ?? '?' }] removed`);
    }
  }
  const sum = (tools: Tool[]) => {
    const sets = new Map<string, number>();

    for (const t of tools) {
      for (const s of String(t._meta?.toolset ?? '?').split(',')) {
        sets.set(s, (sets.get(s) || 0) + tokens(definition(t)));
      }
    }

    return [...sets].map(([k, v]) => `${ k } ~${ v }`).join(', ');
  };

  // An agent sends every tool of its toolset with each request to the model (the plans excepted).
  const sent = (tools: Tool[]) => sum(tools.filter((t) => !t.name.endsWith('Plan')));

  console.log(`\n${ all.length } tools, ${ readOnly.size } in read-only mode. Tokens an agent sends with every request: ${ sent(all) }${ before ? ` (before: ${ sent(before) })` : '' }`);
}

// ── call ───────────────────────────────────────────────────────────────────────────────────────

async function login(api: string): Promise<string> {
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

/** What `human_validation.py` of the agent, and the UI after it, do with the answer of a planning tool. */
function planVerdict(text: string): string {
  let plan: unknown;

  try {
    plan = JSON.parse(text);
  } catch {
    return 'NOT ACCEPTED: not JSON, the agent reports an error';
  }
  if (!Array.isArray(plan)) {
    const { type, message } = (plan || {}) as Json;

    return type === 'no_changes' && message ? 'accepted: no changes – no confirmation, the tool does not run, the model gets the message' : 'NOT ACCEPTED: neither a list nor {"type":"no_changes","message"}';
  }
  const wrong = plan.flatMap((p: Json, i) => {
    const payload = p.payload as Json | string | null;
    const resource = (p.resource || {}) as Json;

    return [
      ...(['create', 'update', 'delete'].includes(String(p.type)) ? [] : [`[${ i }].type is ${ JSON.stringify(p.type) }`]),
      ...(resource.name && resource.kind ? [] : [`[${ i }].resource has no ${ resource.kind ? 'name' : 'kind' }`]),
      ...(!payload || typeof payload !== 'object' ? [`[${ i }].payload is ${ payload ? 'a string' : 'empty' }`] : []),
      ...(p.type === 'update' && !Array.isArray((payload as Json | null)?.patch) ? [`[${ i }].payload has no "patch" (a JSON patch): the UI tells the user nothing about what changes`] : []),
      ...(p.type === 'update' && !((payload as Json | null)?.original && (payload as Json).patched) ? [`[${ i }].payload has no "original" and "patched": no YAML difference to show`] : [])
    ];
  });

  return !plan.length ? 'NOT ACCEPTED: an empty plan, the user confirms nothing' : wrong.length ? `ACCEPTED, but: ${ wrong.join('; ') }` : 'accepted: the user is asked to confirm it';
}

async function call(name: string, json = '{}'): Promise<void> {
  const params = JSON.parse(json === '-' ? fs.readFileSync(0, 'utf8') : json) as Json;
  const api = required(values.api, '--api (or $TEST_RANCHER_API)').replace(/\/$/, '');
  const token = await login(api);

  await using(values.dir, api, token, async(server) => {
    const start = Date.now();
    const result = await server.request<CallResult>('tools/call', {
      name,
      arguments: params
    });
    const text = result.content.map((c) => c.text ?? `(${ c.type })`).join('\n');
    const about = `${ Date.now() - start } ms`;

    process.exitCode = result.isError ? 1 : 0;
    if (values.json) {
      console.log(JSON.stringify(result, null, 2));

      return;
    }
    if (result.isError) {
      console.log(`ERROR (${ about }), what the model gets:\n${ text }`);

      return;
    }
    let body: unknown = text;

    try {
      body = JSON.parse(text);
    } catch { /* plain text */ }
    const { llm, uiContext } = (body && typeof body === 'object' && 'llm' in body ? body : { llm: body }) as { llm: unknown; uiContext?: unknown };
    const seen = typeof llm === 'string' ? llm : JSON.stringify(llm);

    console.log(`ok (${ about }), what the model gets, ~${ tokens(seen) } tokens:\n${ typeof llm === 'string' ? llm : JSON.stringify(llm, null, 2) }`);
    if (uiContext) {
      console.log(`\nuiContext, the UI's links:\n${ JSON.stringify(uiContext) }`);
    }
    if (name.endsWith('Plan')) {
      console.log(`\nplan ${ planVerdict(text) }`);
    }
  });
}

// ── user ───────────────────────────────────────────────────────────────────────────────────────

async function user(name: string, roles: string[]): Promise<void> {
  const api = required(values.api, '--api (or $TEST_RANCHER_API)').replace(/\/$/, '');
  const token = await login(api);
  const post = async(type: string, body: Json) => {
    const res = await fetch(`${ api }/v3/${ type }`, {
      method:  'POST',
      headers: {
        authorization:  `Bearer ${ token }`,
        'content-type': 'application/json'
      },
      body: JSON.stringify(body)
    });
    const created = await res.json() as { id?: string; message?: string };

    if (!res.ok) {
      throw new Error(`${ type }: ${ created.message || res.status }`);
    }

    return created.id!;
  };
  const id = await post('users', {
    type:               'user',
    username:           name,
    name,
    password:           required(values.password, '--password (or $TEST_PASSWORD)'),
    mustChangePassword: false,
    enabled:            true
  });

  for (const role of roles.length ? roles : ['user']) {
    await post('globalrolebindings', {
      type:         'globalRoleBinding',
      globalRoleId: role,
      userId:       id
    });
  }
  console.log(`${ name } is ${ id }: --user ${ name }. Delete it with: kubectl delete users.management.cattle.io ${ id }`);
}

switch (command) {
  case 'list': await list(args); break;
  case 'call': await call(required(args[0], 'a tool name'), args[1]); break;
  case 'user': await user(required(args[0], 'a user name'), args.slice(1)); break;
  default: throw new Error(USAGE);
}
