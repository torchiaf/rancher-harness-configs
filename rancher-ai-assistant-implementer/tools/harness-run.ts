/**
 * Runs another harness through its API, for one side of a change, and follows it to its end.
 *
 *   harness-run.ts start   --url <harness> --state <file> --key <key> --brief <file> --contract <file> [options]
 *   harness-run.ts wait    --url <harness> --state <file> [--for <seconds>]
 *   harness-run.ts answer  --url <harness> --state <file> --question <id> (--text <answer> | --dismiss)
 *   harness-run.ts ask     --state <file of the other side> (--text <question> | --message <id>) [--for <seconds>]
 *   harness-run.ts result  --state <file>
 *   harness-run.ts cancel  --url <harness> --state <file>
 *
 * With the state file in `<run folder>/subruns/`, cancelling the run that uses this cancels the other one too.
 *
 * `start` returns at once. What it does depends on the earlier runs in the state file:
 *   - none, or one that wrote no code: a new run;
 *   - one that pushed its branch: a new run that continues that branch;
 *   - one that ended before it pushed: the same run again from its `implement` step, where its work still is;
 *   - one with the same work order that is still running, or passed with the same --steps: nothing is started, `wait`
 *     follows that one.
 * Only a new run takes --steps: one that is still running, or starts again, keeps those it was started with.
 * With `implement` turned off nobody can fix what the tests find, so the run tests once.
 * It is safe to repeat: the same --key and work order never start a second run.
 *   --brief <file>       the issue brief of this side
 *   --contract <file>    what the two sides agreed on. Both go to the run as its `brief` input, as they are
 *   --note <text>        what the developer asked for, added to them
 *   --input <key=value>  another run input (repeat it for lists)
 *   --steps <list>       steps to turn on or off, over that harness's own settings: "components=on, deploy=off".
 *                        Its built-in ones too: "memory=off"
 *   --off <step>         a step that is off unless --steps turns it on (repeat it); one that harness does not have is ignored
 *   --expect <name>      fail when the harness at --url runs another configuration
 *   --questions          its agents may ask questions: `wait` returns them, `answer` answers. They never reach the user
 *
 * `wait` prints each step that finishes. Exit code: 0 the run ended (its result is printed), 3 still running (call it
 * again), 4 an agent of the run waits for an answer, 1 an error.
 *
 * `ask` asks the run of the other side, which goes on with its work: another agent replies, from its code, logs and results.
 * Exit code: 0 the reply is printed, 3 it is still being written (the command to go on is printed), 5 there is none.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

interface Run { key: string; id: string; how: 'new' | 'continued' | 'again' | 'same'; order: string; steps?: string; cursor?: string; status?: string; branch?: Branch | null }
interface Branch { pushedTo: string; branch: string; commit: string; pullRequest: { number: number; url: string } | null }
/** `url` and `id` are the last run's: where the harness looks for the runs to cancel with this one (`<run folder>/subruns/`). */
interface State { url?: string; id?: string; runs: Run[] }
type Json = Record<string, unknown>;

/** How long a harness that does not answer is tried again: it may be restarting. */
const RETRY_MS = { start: 30_000, other: 5 * 60_000 };
const ENDED = ['passed', 'failed', 'cancelled'];
/** What a run is told before its brief. */
const INTRO = `This is the issue brief of this run, as JSON, and the contract with the other side of the change. The issue was already
analysed: wherever you look for the issue brief in the upstream artifacts, use this one, also when there is another.
\`fixes\`, when there are any, come first: a joint test found them.

The other side is being written at the same time, from the same contract. **The contract is fixed**: do exactly what it says,
and use its examples in your tests. If it cannot work, do not change it and do not work around it: report \`blocked\`, quote
the sentence and say why. The same when you need something from the other side that it does not say.`;
/** Told to a run whose agents may ask. Not part of its work order: it says how to work, not on what. */
const ASKING = `\n\nYou can ask. When the contract does not say something you need, or you are not sure what it means, ask before you
report \`blocked\`. An answer explains the contract and never changes it: when it has to change, you are told to report \`blocked\`.`;
/** What the run of the other side is told with a question. */
const QUESTION = `A question from those who write the other side of this change, at the same time as this run. Answer from the contract, and
from the code as this run has it now, in a few sentences: exact names, values and order. Say what is not written yet. The
contract is fixed: if the true answer is not what it says, or if it does not say, tell them so.\n\n`;
const { values, positionals: [command] } = parseArgs({
  allowPositionals: true,
  options:          {
    url:       { type: 'string' },
    state:     { type: 'string' },
    key:       { type: 'string' },
    brief:     { type: 'string' },
    contract:  { type: 'string' },
    note:      { type: 'string' },
    input:     { type: 'string', multiple: true, default: [] },
    off:       { type: 'string', multiple: true, default: [] },
    steps:     { type: 'string', default: '' },
    expect:    { type: 'string' },
    questions: { type: 'boolean', default: false },
    for:       { type: 'string', default: '540' },
    question:  { type: 'string' },
    text:      { type: 'string' },
    message:   { type: 'string' },
    dismiss:   { type: 'boolean', default: false }
  }
});

function required(name: 'url' | 'state' | 'key' | 'question' | 'brief' | 'contract'): string {
  const value = values[name];

  if (!value) {
    throw new Error(`--${ name } is required`);
  }

  return value;
}

const read = (): State => (fs.existsSync(required('state')) ? JSON.parse(fs.readFileSync(required('state'), 'utf8')) as State : { runs: [] });

function save(state: State): void {
  const file = required('state');

  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${ file }.tmp`, JSON.stringify({
    ...state,
    url: values.url || state.url,
    id:  state.runs.at(-1)?.id
  }, null, 2));
  fs.renameSync(`${ file }.tmp`, file);
}

function last(state: State): Run {
  const run = state.runs.at(-1);

  if (!run) {
    throw new Error('no run was started yet');
  }

  return run;
}

/** A call to the harness, tried again when it does not answer. */
async function call<T>(method: string, route: string, body?: Json, headers: Record<string, string> = {}): Promise<T> {
  const base = command === 'ask' ? read().url! : required('url');
  const url = `${ base.replace(/\/+$/, '') }/api/v1${ route }`;

  for (const start = Date.now(); ;) {
    let res: Response;

    try {
      res = await fetch(url, {
        method,
        headers: {
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...headers
        },
        body: body && JSON.stringify(body)
      });
      if (res.status < 502 || res.status > 504) {
        const text = await res.text();

        if (!res.ok) {
          throw Object.assign(new Error(`${ method } ${ url }: HTTP ${ res.status } ${ text.slice(0, 500) }`), { final: true, status: res.status });
        }

        return (text ? JSON.parse(text) : {}) as T;
      }
      throw new Error(`HTTP ${ res.status }`);
    } catch (e) {
      if ((e as { final?: boolean }).final || Date.now() - start > (command === 'start' ? RETRY_MS.start : RETRY_MS.other)) {
        throw (e as { final?: boolean }).final ? e : new Error(`the harness at ${ base } does not answer: ${ (e as Error).message }`);
      }
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

interface Result { id: string; status: string; error?: string; steps: Record<string, { status: string; summary?: string; error?: string }>; outputs: Record<string, Json> }

const resultFile = (run: Run) => path.join(path.dirname(required('state')), `${ run.key }-result.json`);

/** What the caller needs of a result; the rest is in the file. */
function digest(run: Run): Json {
  const { status, error, steps, outputs } = JSON.parse(fs.readFileSync(resultFile(run), 'utf8')) as Result;
  const pick = (step: string, ...keys: string[]) => outputs[step] && Object.fromEntries(keys.filter((k) => outputs[step][k] !== undefined).map((k) => [k, outputs[step][k]]));

  return {
    run:    run.id,
    status,
    error,
    branch: run.branch,
    steps:  Object.fromEntries(Object.entries(steps).map(([id, s]) => [id, [s.status, s.error || s.summary].filter(Boolean).join(' – ')])),
    change: pick('implement', 'summary', 'changedFiles', 'testsAdded', 'e2eSpecs', 'notes'),
    checks: pick('test', 'summary', 'checks', 'failures'),
    pullRequest: pick('publish', 'proposedPullRequest', 'media'),
    file:   resultFile(run)
  };
}

function branchOf({ outputs, status }: Result): Branch | null {
  const p = outputs.publish as Partial<Branch> | undefined;

  return status === 'passed' && p && [p.pushedTo, p.branch, p.commit].every((v) => v && typeof v === 'string') ? {
    pushedTo:    p.pushedTo!,
    branch:      p.branch!,
    commit:      p.commit!,
    pullRequest: p.pullRequest || null
  } : null;
}

/** The steps to turn on or off: `--off`, then `--steps`, which wins. Throws on one that harness does not have: a typing mistake. */
function switches(known: string[]): Record<string, boolean> {
  const chosen = values.steps.split(/[\s,]+/).filter(Boolean).map((item): [string, boolean] => {
    const [, step, value] = item.match(/^([\w-]+)=(on|off)$/) || [];

    if (!known.includes(step)) {
      throw new Error(`--steps: "${ item }" is not <step>=on or <step>=off, with one of its steps: ${ known.join(', ') }`);
    }

    return [step, value === 'on'];
  });

  return {
    ...Object.fromEntries(values.off.filter((s) => known.includes(s)).map((s) => [s, false])),
    ...Object.fromEntries(chosen)
  };
}

async function start(): Promise<void> {
  const state = read();
  const key = required('key');
  const known = state.runs.find((r) => r.key === key);

  if (known) {
    return console.log(`already started: run ${ known.id }`);
  }
  const config = await call<{ name: string; steps: { id: string }[]; builtins?: { id: string }[]; enabled?: Record<string, boolean> }>('GET', '/config');

  if (values.expect && config.name !== values.expect) {
    throw new Error(`the harness at ${ required('url') } runs "${ config.name }", not "${ values.expect }": check the URL`);
  }
  const enabled = switches([...config.steps, ...(config.builtins || [])].map((s) => s.id));
  const writes = enabled.implement ?? config.enabled?.implement ?? true;
  const brief = [
    INTRO,
    ...(values.note ? [`What the developer asked for this change:\n\n${ values.note }`] : []),
    `## The brief\n\n\`\`\`json\n${ fs.readFileSync(required('brief'), 'utf8').trim() }\n\`\`\``,
    fs.readFileSync(required('contract'), 'utf8').trim()
  ].join('\n\n');
  const order = createHash('sha256').update(brief).digest('hex');
  const asking = values.questions ? ASKING : '';
  // Older harnesses only know true and false.
  const interruptMode = values.questions ? 'agents' : false;
  const previous = state.runs.at(-1);
  const before = previous && await call<Result>('GET', `/runs/${ previous.id }/result`);

  const pushed = before && branchOf(before);
  const steps = values.steps.trim();
  // Runs of earlier versions of this tool do not say.
  const otherSteps = (previous?.steps ?? steps) !== steps;
  const keepsSteps = otherSteps ? `. It keeps the steps it was started with ("${ previous!.steps }"), not --steps "${ steps }"` : '';

  if (before && previous.order === order && ((pushed && !otherSteps) || !ENDED.includes(before.status))) {
    state.runs.push({
      key,
      id:  previous.id,
      how:   'same',
      order,
      steps: previous.steps
    });
    save(state);

    return console.log(`run ${ previous.id } has the same work order and ${ pushed ? 'passed' : 'is still running' }: wait follows it${ keepsSteps }`);
  }
  if (before && !ENDED.includes(before.status)) {
    throw new Error(`run ${ previous.id } is still ${ before.status }, with an older work order: wait for it, or cancel it`);
  }
  const wrote = before && before.steps.implement && !['pending', 'skipped'].includes(before.steps.implement.status);

  if (before && !pushed && wrote) {
    await call('POST', `/runs/${ previous.id }/rerun`, {
      step:          'implement',
      prompt:        `${ brief }\n\nThis replaces the "Issue brief" run input. Your earlier work is on the branch: go on from it.${ asking }`,
      interruptMode
    });
    state.runs.push({
      key,
      id:     previous.id,
      how:    'again',
      order,
      steps:  previous.steps,
      cursor: new Date().toISOString()
    });
    save(state);

    return console.log(`run ${ previous.id } started again from implement${ keepsSteps }`);
  }
  const inputs: Record<string, string | string[]> = {};

  for (const pair of values.input) {
    const [, name, value] = pair.match(/^([^=]+)=(.*)$/s) || [];

    if (!name) {
      throw new Error(`--input expects key=value, got "${ pair }"`);
    }
    if (value) {
      inputs[name] = name in inputs ? [inputs[name], value].flat() : value;
    }
  }
  const { id } = await call<{ id: string }>('POST', '/runs', {
    inputs: {
      ...inputs,
      brief: (pushed ? `${ brief }\n\n## The branch to continue\n\nThis change was started: continue its branch, on top of what is there. It is the \`existingPullRequest\` of the brief:\n\n\`\`\`json\n${ JSON.stringify({
        number:     pushed.pullRequest?.number ?? null,
        url:        pushed.pullRequest?.url ?? null,
        headRepo:   pushed.pushedTo,
        headBranch: pushed.branch,
        headSha:    pushed.commit
      }, null, 2) }\n\`\`\`` : brief) + asking
    },
    enabled,
    interruptMode,
    ...(writes ? {} : { maxIterations: 1 })
  }, { 'idempotency-key': createHash('sha256').update(`${ path.resolve(required('state')) } ${ key } ${ order }`).digest('hex') });

  state.runs.push({
    key,
    id,
    how: pushed ? 'continued' : 'new',
    order,
    steps
  });
  save(state);
  console.log(`started run ${ id }${ pushed ? `, continuing ${ pushed.branch } of ${ pushed.pushedTo }` : '' }`);
  console.log(`steps turned on or off: ${ Object.entries(enabled).map(([s, on]) => `${ s }=${ on ? 'on' : 'off' }`).join(', ') || 'none' }`);
  if (!writes) {
    console.log('implement is off: it writes no code, and tests what is there');
  }
}

interface Progress { status: string; cursor: string; changes: { title: string; status: string; iteration: number; summary?: string; error?: string; at: string }[]; questions: { id: string; title: string; question: string; options?: string[] }[] }

async function wait(): Promise<void> {
  const state = read();
  const run = last(state);
  const deadline = Date.now() + Number(values.for) * 1000;

  while (!run.status) {
    const news = await Promise.race([
      call<Progress>('GET', `/runs/${ run.id }/wait${ run.cursor ? `?since=${ encodeURIComponent(run.cursor) }` : '' }`),
      new Promise<null>((r) => setTimeout(() => r(null), Math.max(0, deadline - Date.now())))
    ]);

    if (!news) {
      console.log(`run ${ run.id } is still running: call wait again`);
      process.exit(3);
    }
    for (const c of news.changes) {
      console.log(`${ c.at.slice(11, 19) } [${ c.iteration }] ${ c.title }: ${ c.status }${ c.error || c.summary ? ` – ${ c.error || c.summary }` : '' }`);
    }
    run.cursor = news.cursor;
    if (ENDED.includes(news.status)) {
      const result = await call<Result>('GET', `/runs/${ run.id }/result`);

      fs.writeFileSync(resultFile(run), JSON.stringify(result, null, 2));
      run.status = news.status;
      run.branch = branchOf(result);
    }
    save(state);
    if (!run.status && news.questions.length) {
      console.log(JSON.stringify({ questions: news.questions }, null, 2));
      process.exit(4);
    }
  }
  console.log(JSON.stringify(digest(run), null, 2));
}

const NO_REPLY = 5;

async function ask(): Promise<void> {
  const deadline = Date.now() + Number(values.for) * 1000;
  const none = (why: string): never => {
    console.log(`no reply: ${ why }`);
    process.exit(NO_REPLY);
  };
  const run = read().runs.at(-1);

  if (!run) {
    return none('the other side has not started its run');
  }
  let id = values.message;

  if (!id) {
    if (!values.text?.trim()) {
      throw new Error('--text is required');
    }
    try {
      ({ id } = await call<{ id: string }>('POST', `/runs/${ run.id }/chat`, { text: QUESTION + values.text.trim() }));
    } catch (e) {
      if ((e as { status?: number }).status !== 409) {
        throw e;
      }

      return none((e as Error).message);
    }
  }
  for (;;) {
    const reply = await Promise.race([
      call<{ status: string; text?: string; error?: string }>('GET', `/runs/${ run.id }/chat/${ encodeURIComponent(id) }/reply`),
      new Promise<null>((r) => setTimeout(() => r(null), Math.max(0, deadline - Date.now())))
    ]);

    if (reply && reply.status !== 'pending') {
      return reply.status === 'done' ? console.log(reply.text) : none(reply.error || reply.status);
    }
    if (!reply || Date.now() >= deadline) {
      console.log(`the reply is still being written: ask --state ${ required('state') } --message ${ id }`);
      process.exit(3);
    }
  }
}

async function main(): Promise<void> {
  switch (command) {
    case 'start': return start();
    case 'wait': return wait();
    case 'ask': return ask();
    case 'result': {
      const run = last(read());

      return console.log(run.status ? JSON.stringify(digest(run), null, 2) : `run ${ run.id } has not ended: call wait`);
    }
    case 'answer':
      if (!values.dismiss && !values.text) {
        throw new Error('--text or --dismiss is required');
      }
      await call('POST', `/runs/${ last(read()).id }/questions/${ encodeURIComponent(required('question')) }`, values.dismiss ? { dismiss: true } : { answer: values.text });

      return console.log('answered: call wait again');
    case 'cancel':
      await call('POST', `/runs/${ last(read()).id }/cancel`, {});

      return console.log('cancelled: call wait to see it end');
    default: throw new Error('usage: harness-run.ts start|wait|answer|ask|result|cancel … (see the top of the file)');
  }
}

main().then(() => process.exit(), (err: Error) => {
  console.error(`✖ ${ err.message }`);
  process.exit(1);
});
