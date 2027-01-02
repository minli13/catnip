import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import stringWidth from 'string-width';

import { createProgram } from '../lib/cli.js';
import { readSettings } from '../lib/settings.js';

const repo = 'owner/repo';
const item = {
    number: 42, state: 'open', title: 'A useful fix', updated_at: '2026-12-10T00:00:00Z',
    repository_url: 'https://api.github.com/repos/owner/repo', body: 'private payload',
};

function fixture(t, settingsReader = () => ({ color: 'auto', animation: 'auto' })) {
    const previous = process.exitCode;
    const keys = ['CATNIP_PLAIN', 'CATNIP_COLOR', 'CATNIP_ANIMATION', 'NO_COLOR', 'FORCE_COLOR'];
    const environment = new Map(keys.map(key => [key, process.env[key]]));
    t.after(() => {
        process.exitCode = previous;
        for (const [key, value] of environment) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    });
    const stdout = [];
    const stderr = [];
    t.mock.method(console, 'log', line => stdout.push(line));
    t.mock.method(console, 'error', line => stderr.push(line));
    const calls = [];
    const github = {
        width: 80,
        confirm: () => false,
        transport: async url => {
            calls.push(url);
            return Response.json([]);
        },
    };
    async function run(args, interactive = false) {
        stdout.length = stderr.length = calls.length = 0;
        process.exitCode = 0;
        const program = createProgram({
            github, interactive: () => interactive,
            settingsReader,
        });
        const command = program.commands.find(entry => entry.name() === 'github');
        command.exitOverride().configureOutput({
            writeOut: line => stdout.push(line), writeErr: line => stderr.push(line),
        });
        try {
            await program.parseAsync(['node', 'catnip', 'github', ...args]);
        } catch (error) {
            if (!error.code?.startsWith('commander.')) throw error;
            process.exitCode = error.exitCode;
        }
        return { out: stdout.join('\n'), err: stderr.join('\n'), code: process.exitCode };
    }
    return { run, github, calls, stdout };
}

test('GitHub help, invalid usage and missing authorization stay offline', async t => {
    const { run, calls, github } = fixture(t);
    github.confirm = () => assert.fail('unexpected confirmation');
    const help = await run(['--help']);
    assert.equal(help.code, 0);
    assert.match(help.out, /api\.github\.com/);
    assert.equal(calls.length, 0);
    for (const args of [[], ['bad', '--yes'], [repo, 'extra', '--yes'], [repo, '--unknown', '--yes'], [repo], [repo, '--json']]) {
        const { out, err, code } = await run(args, args.includes('--json'));
        assert.equal(code, 2);
        assert.equal(out, '');
        assert.ok(err);
        assert.equal(calls.length, 0);
    }
});

test('F21-R02 invalid settings preserve GitHub consent, safe diagnostics and exit codes', async t => {
    const root = fs.mkdtempSync(path.join(tmpdir(), 'catnip-private-settings-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const file = path.join(root, 'settings.json');
    const { run, calls, github } = fixture(t, () => readSettings(file));
    for (const contents of ['{"color":"private-value"}', '{"color":"private-value"', 'null']) {
        fs.writeFileSync(file, contents);
        for (const args of [[repo], [repo, '--json'], ['bad', '--yes']]) {
            const { code, out, err } = await run(args);
            assert.equal(code, 2);
            assert.equal(out, '');
            assert.match(err, args[0] === repo ? /requires --yes/ : /owner\/repository/);
            assert.doesNotMatch(err, /private|settings\.json|\.js:\d+|Error:|\n\s+at /);
            assert.equal(calls.length, 0);
        }
        const declined = await run([repo], true);
        assert.equal(declined.code, 0);
        assert.equal(calls.length, 0);
        const approved = await run([repo, '--yes']);
        assert.equal(approved.code, 0);
        assert.match(approved.out, /Open issues/);
        assert.match(approved.err, /^Warning: Catnip settings are invalid and were preserved/);
        assert.equal(calls.length, 2);
        const json = await run([repo, '--json', '--yes']);
        assert.equal(json.code, 0);
        assert.equal(json.err, '');
        assert.equal(JSON.parse(json.out).schemaVersion, 1);
        assert.equal(fs.readFileSync(file, 'utf8'), contents);
    }
    github.transport = async () => { throw new Error('private failure'); };
    const failed = await run([repo, '--yes']);
    assert.equal(failed.code, 1);
    assert.match(failed.err, /Cannot reach GitHub/);
    assert.doesNotMatch(failed.err, /private|TypeError/);
    github.confirm = () => process.emit('SIGINT');
    const interrupted = await run([repo], true);
    assert.equal(interrupted.code, 130);
    assert.doesNotMatch(interrupted.err, /private|TypeError/);
    assert.equal(fs.readFileSync(file, 'utf8'), 'null');
    assert.deepEqual(fs.readdirSync(root), ['settings.json']);
});

test('GitHub previews each invocation and only accepts explicit confirmation', async t => {
    const { run, github, calls, stdout } = fixture(t);
    let prompts = 0;
    for (const answer of [true, false, undefined, Symbol('cancel')]) {
        github.confirm = () => {
            prompts++;
            assert.equal(calls.length, 0);
            const preview = stdout.join('\n').replace(/\s+/g, ' ');
            assert.match(preview, /owner\/repo/);
            assert.match(preview, /four anonymous HTTPS requests to api.github.com/);
            assert.match(preview, /IP address/);
            assert.match(preview, /No credentials or local project data/);
            return answer;
        };
        const { code, err, out } = await run([repo], true);
        assert.equal(code, 0);
        assert.equal(err, '');
        assert.equal(calls.length, answer === true ? 2 : 0);
        assert.equal(out.includes('None open.'), answer === true);
    }
    assert.equal(prompts, 4);
});

test('GitHub --yes renders bounded, plain sections without prompting', async t => {
    const { run, github } = fixture(t);
    github.width = 24;
    github.confirm = () => assert.fail('unexpected confirmation');
    github.transport = async url => Response.json(url.includes('/issues?')
        ? Array.from({ length: 11 }, (_, i) => ({ ...item, number: i + 1 }))
        : [{ ...item, base: { repo: { full_name: repo } } }]);
    for (const mode of ['--no-color', '--plain']) {
        const { out, err, code } = await run([repo, '--yes', mode]);
        assert.equal(code, 0);
        assert.equal(err, '');
        assert.match(out, /Open issues\n#11 A useful fix/);
        assert.match(out, /Open pull requests\n#42 A useful fix/);
        assert.match(out.replace(/\s+/g, ' '), /More available/);
        assert.doesNotMatch(out, /\x1b|private payload|#1 /);
        assert.ok(out.split('\n').every(line => line.length <= 24));
    }
});

test('F21-R03 GitHub wraps titles by terminal cells without splitting graphemes', async t => {
    const { run, github } = fixture(t);
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    const clusters = text => Array.from(segmenter.segment(text), part => part.segment);
    const issues = '界'.repeat(10);
    const pulls = '👩🏽‍💻e\u0301🇯🇵'.repeat(4);
    github.transport = async url => Response.json(url.includes('/issues?')
        ? [{ ...item, title: issues }]
        : [{ ...item, number: 43, title: pulls, base: { repo: { full_name: repo } } }]);
    for (const width of [12, 7, 2]) {
        github.width = width;
        const { code, out, err } = await run([repo, '--yes', '--plain']);
        assert.equal(code, 0);
        assert.equal(err, '');
        const lines = out.split('\n');
        assert.ok(lines.every(line => stringWidth(line) <= width), out);
        const titles = lines.flatMap(clusters).filter(cluster => !/^[ -~·]$/.test(cluster));
        assert.deepEqual(titles, clusters(issues + pulls));
    }
    github.width = 1;
    const { out } = await run([repo, '--yes', '--plain']);
    assert.ok(out.split('\n').every(line => stringWidth(line) <= 1));
    assert.equal(out.match(/\?/g).length, 18);
});

test('F21-R03 GitHub JSON preserves Unicode titles at every width', async t => {
    const { run, github } = fixture(t);
    const title = '界  👩🏽‍💻 e\u0301 🇯🇵';
    github.transport = async url => Response.json(url.includes('/issues?')
        ? [{ ...item, title }]
        : [{ ...item, number: 43, title, base: { repo: { full_name: repo } } }]);
    const args = [repo, '--json', '--yes'];
    const wide = await run(args);
    github.width = 1;
    const narrow = await run(args);
    assert.deepEqual(narrow, wide);
    assert.equal(narrow.code, 0);
    assert.equal(narrow.err, '');
    const result = JSON.parse(narrow.out);
    assert.equal(result.issues.items[0].title, title);
    assert.equal(result.pullRequests.items[0].title, title);
});

test('F21-R04 recovered results exit 1 without exposing rejected records or changing schema 1', async t => {
    const { run, github } = fixture(t);
    github.transport = async url => Response.json(url.includes('/issues?')
        ? [{ ...item, title: 'rejected-secret', pull_request: null }, item]
        : []);
    for (const args of [[repo, '--yes', '--json'], [repo, '--yes', '--plain']]) {
        const { code, out, err } = await run(args);
        assert.equal(code, 1);
        assert.match(err, /Open issues: GitHub returned unexpected data/);
        assert.doesNotMatch(out + err, /rejected-secret|private payload|pull_request/);
        if (args.includes('--json')) {
            assert.deepEqual(JSON.parse(out), {
                schemaVersion: 1, repository: repo,
                issues: {
                    status: 'incomplete', error: 'invalid_response',
                    items: [{ number: 42, title: item.title, url: 'https://github.com/owner/repo/issues/42', updatedAt: item.updated_at }],
                },
                pullRequests: { status: 'ok', items: [], error: null },
            });
        } else {
            assert.match(out, /#42 A useful fix\nResults incomplete/);
        }
    }
});

test('GitHub JSON emits one schema 1 object for successful, partial and failed reads', async t => {
    const { run, github, stdout } = fixture(t);
    for (const failures of [0, 1, 2]) {
        github.transport = async url => failures === 2 || (failures && url.includes('/pulls?'))
            ? new Response('private payload', { status: 404 })
            : Response.json(url.includes('/issues?') ? [item] : []);
        const { out, err, code } = await run([repo, '--json', '--yes']);
        assert.equal(code, failures ? 1 : 0);
        assert.equal(stdout.length, 1);
        const result = JSON.parse(out);
        assert.equal(result.schemaVersion, 1);
        assert.equal(result.repository, repo);
        assert.equal(result.issues.status, failures === 2 ? 'unavailable' : 'ok');
        assert.equal(result.pullRequests.error, failures ? 'not_found' : null);
        assert.equal(result.issues.items.length, failures === 2 ? 0 : 1);
        if (failures) assert.match(err, /Open pull requests: Repository missing/);
        else assert.equal(err, '');
        assert.doesNotMatch(out + err, /private payload|\x1b/);
    }
});

test('F21-R05 malformed relations report uncertain coverage in JSON and human output', async t => {
    const { run, github, calls } = fixture(t);
    for (const relation of [
        '=next', '"next,prev"', '"next;"', '"https://private.invalid/%ZZ"',
        '"https://private.invalid/<bad>"', '"https://private.invalid/|"',
        '"next https://private.invalid/%ZZ"',
        '"https://private.invalid/a\u00a0"', '"https://private.invalid/a\u00a0next"',
        '"https://private.invalid/a\tnext"', '"foo://[v1.ab]/x"',
    ]) {
        github.transport = async url => {
            calls.push(url);
            if (url.includes('/pulls?')) return Response.json([]);
            const Link = '<https://private.invalid/page>; rel=' + relation;
            return Response.json([{ ...item, pull_request: {} }], { headers: { Link } });
        };
        for (const mode of ['--json', '--plain']) {
            const { code, out, err } = await run([repo, '--yes', mode]);
            assert.equal(code, 1, relation);
            assert.equal(calls.length, 2);
            assert.match(err, /Open issues: GitHub returned unexpected data/);
            assert.doesNotMatch(out + err, /private\.invalid|rel=/);
            if (mode === '--json') {
                const result = JSON.parse(out);
                assert.deepEqual(result.issues, { status: 'incomplete', items: [], error: 'invalid_response' });
                assert.equal(result.pullRequests.status, 'ok');
            } else {
                assert.match(out, /Open issues\nResults incomplete.\nOpen pull requests\nNone open/);
            }
        }
    }
});

test('F21-R05 valid extension relations preserve local pagination and successful JSON', async t => {
    const { run, github, calls } = fixture(t);
    github.transport = async url => {
        calls.push(url);
        if (url.includes('/pulls?')) return Response.json([]);
        const rel = calls.length === 1 ? 'next  urn:example:a%20b' : 'https://private.invalid/next';
        const Link = '<https://private.invalid/page>; rel="' + rel + '"';
        return Response.json(calls.length === 1 ? [] : [item], { headers: { Link } });
    };
    const { code, out, err } = await run([repo, '--yes', '--json']);
    assert.equal(code, 0);
    assert.equal(calls.length, 3);
    assert.equal(JSON.parse(out).issues.items[0].number, 42);
    assert.doesNotMatch(out + err + calls.join(' '), /private\.invalid|urn:example/);
});

test('GitHub distinguishes incomplete results from empty sections', async t => {
    const { run, github } = fixture(t);
    github.transport = async url => Response.json([], url.includes('/issues?')
        ? { headers: { Link: '<https://example.invalid/>; rel="next"' } } : {});
    const { out, err, code } = await run([repo, '--yes']);
    assert.equal(code, 1);
    assert.match(out, /Open issues\nResults incomplete.\nOpen pull requests\nNone open/);
    assert.match(err, /retrieval limit/);
});

test('GitHub Ctrl+C cancels confirmation or retrieval and removes the listener', async t => {
    const { run, github, calls } = fixture(t);
    const before = process.listenerCount('SIGINT');
    github.confirm = () => process.emit('SIGINT');
    assert.equal((await run([repo], true)).code, 130);
    assert.equal(calls.length, 0);
    github.transport = async (url, { signal }) => {
        calls.push(url);
        process.emit('SIGINT');
        signal.throwIfAborted();
    };
    assert.deepEqual(await run([repo, '--json', '--yes']), { out: '', err: '', code: 130 });
    assert.equal(calls.length, 1);
    assert.equal(process.listenerCount('SIGINT'), before);
});

test('GitHub uses validated retry guidance only on stderr and never retries', async t => {
    const { run, github, calls } = fixture(t);
    t.mock.timers.enable({ apis: ['Date'], now: 1800000000000 });
    for (const [headers, guidance] of [
        [{ 'Retry-After': '30', 'X-RateLimit-Reset': '1800000090' }, 'Retry after 30 seconds.'],
        [{ 'X-RateLimit-Reset': '1800000090' }, 'Retry after 90 seconds.'],
        [{ 'Retry-After': 'private data', 'X-RateLimit-Reset': '123' }, 'Try again later.'],
    ]) {
        github.transport = async url => {
            calls.push(url);
            return new Response('private data', { status: 429, headers });
        };
        const { code, out, err } = await run([repo, '--json', '--yes']);
        assert.equal(code, 1);
        assert.equal(calls.length, 1);
        const failed = { status: 'unavailable', error: 'rate_limited', items: [] };
        assert.deepEqual(JSON.parse(out), { schemaVersion: 1, repository: repo, issues: failed, pullRequests: failed });
        assert.ok(err.includes(guidance));
        assert.doesNotMatch(err, /private data|180000/);
    }
});

test('GitHub reports partial failures safely in human and JSON modes', async t => {
    const { run, github } = fixture(t);
    github.transport = async url => {
        if (url.includes('/issues?')) return Response.json([{ ...item, title: '\x1b[31mFix\u202e\nnow' }]);
        throw new Error('private connection error');
    };
    for (const json of [true, false]) {
        const { code, out, err } = await run([repo, '--yes', ...(json ? ['--json'] : [])]);
        assert.equal(code, 1);
        assert.match(err, /Open pull requests: Cannot reach GitHub/);
        assert.doesNotMatch(out + err, /private|\x1b|\u202e/);
        if (json) {
            const result = JSON.parse(out);
            assert.equal(result.issues.items[0].title, 'Fix now');
            assert.equal(result.pullRequests.error, 'network');
        } else {
            assert.match(out, /#42 Fix now/);
            assert.match(out, /Open pull requests\nUnavailable/);
        }
    }
});
