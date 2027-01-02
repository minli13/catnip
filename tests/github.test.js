import assert from 'node:assert/strict';
import test from 'node:test';

import { fetchGitHubContext, isGitHubRepository } from '../lib/github.js';

const repository = 'Owner/my.repo-1';
const api = 'https://api.github.com/repos/Owner/my.repo-1';
const updated = '2026-12-01T10:00:00Z';
const next = { Link: '<https://evil.invalid/redirect?page=500>; rel="next", <https://evil.invalid/>; rel="last"' };

function issue(number, fields = {}) {
    return {
        repository_url: api.toLowerCase(), number, state: 'open', title: 'Title', updated_at: updated,
        html_url: 'https://evil.invalid/', body: 'private fixture', ...fields,
    };
}

function pull(number) {
    return issue(number, { repository_url: undefined, draft: true, base: { repo: { full_name: repository } } });
}

function response(data, headers = {}, status = 200) {
    return new Response(JSON.stringify(data), { headers, status });
}

function fixture(...responses) {
    const calls = [];
    async function transport(url, options) {
        calls.push({ url, options });
        return responses.shift();
    }
    return { calls, transport };
}

test('GitHub validates explicit repository input and requires injected transport', async () => {
    const client = fixture();
    for (const value of ['', null, 'https://github.com/a/b', 'a/..', 'a/.', 'a/b/c', 'a/b?c', 'a/%2f', 'a/b\n', 'a/b\\c']) {
        assert.equal(isGitHubRepository(value), false);
        await assert.rejects(fetchGitHubContext(value, client), /Invalid GitHub repository/);
    }
    assert.equal(isGitHubRepository('a/.github_test'), true);
    await assert.rejects(fetchGitHubContext(repository), /transport required/);
    assert.equal(client.calls.length, 0);
});

test('GitHub never reads ambient GitHub credentials', async t => {
    const client = fixture(response([]), response([]));
    const reads = [];
    const env = {
        get GH_TOKEN() { reads.push('GH_TOKEN'); return 'fixture-token'; },
        get GITHUB_TOKEN() { reads.push('GITHUB_TOKEN'); return 'fixture-token'; },
    };
    const fakeProcess = Object.create(process, { env: { value: env } });
    const getter = t.mock.getter(globalThis, 'process', () => fakeProcess);
    try {
        await fetchGitHubContext(repository, client);
    } finally {
        getter.mock.restore();
    }
    assert.deepEqual(reads, []);
    assert.equal(client.calls.length, 2);
});

test('GitHub fixes request order and headers and ignores response-controlled URLs', async () => {
    const client = fixture(
        response([issue(3, { pull_request: {} }), issue(1)], next),
        response([pull(3)]),
        response([issue(1), issue(2)], next),
        response([issue(4, { title: '\x1b[31mHello\x1b[0m\nworld', updated_at: '2026-11-01T00:00:00Z' })]),
    );
    const result = await fetchGitHubContext(repository, client);
    const query = '?state=open&sort=updated&direction=desc&per_page=';
    assert.deepEqual(client.calls.map(call => call.url), [
        api + '/issues' + query + '30&page=1',
        api + '/pulls' + query + '11&page=1',
        api + '/issues' + query + '30&page=2',
        api + '/issues' + query + '30&page=3',
    ]);
    for (const { options } of client.calls) {
        const { signal, ...request } = options;
        assert.ok(signal instanceof AbortSignal);
        assert.deepEqual(request, {
            method: 'GET', redirect: 'manual', credentials: 'omit',
            headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'catnip-cli', 'X-GitHub-Api-Version': '2026-03-10' },
        });
    }
    assert.deepEqual(result, {
        schemaVersion: 1, repository,
        issues: {
            status: 'ok', error: null,
            items: [2, 1, 4].map(number => ({
                number, title: number === 4 ? 'Hello world' : 'Title',
                url: 'https://github.com/Owner/my.repo-1/issues/' + number,
                updatedAt: number === 4 ? '2026-11-01T00:00:00Z' : updated,
            })),
        },
        pullRequests: {
            status: 'ok', error: null,
            items: [{ number: 3, title: 'Title', url: 'https://github.com/Owner/my.repo-1/pull/3', updatedAt: updated }],
        },
    });
});

test('GitHub distinguishes ten from eleven unique results independently', async () => {
    for (const count of [10, 11]) {
        const numbers = Array.from({ length: count }, (_, i) => i + 1);
        const client = fixture(
            response([...numbers.map(n => issue(n)), issue(1)], count === 11 ? next : {}),
            response(numbers.map(n => pull(n + 20))),
        );
        const result = await fetchGitHubContext(repository, client);
        for (const section of [result.issues, result.pullRequests]) {
            assert.equal(section.status, count === 11 ? 'limited' : 'ok');
            assert.equal(section.items.length, 10);
            assert.equal(section.error, null);
        }
        assert.equal(result.issues.items[0].number, count);
        assert.equal(client.calls.length, 2);
    }
});

test('F21-R01 finds next after other parameters and constructs only local page URLs', async () => {
    const mixed = [issue(1, { pull_request: {} })];
    for (const Link of [
        '<https://example.invalid>; type="application/json"; rel="next"',
        '<https://other.invalid>; rel="prev", <https://example.invalid/a,b;c>; title="a, \\"b;c\\""; REL = "alternate NEXT"; type=json',
        '<https://example.invalid?page=99>; title="page"; rel=next; foo=bar',
    ]) {
        const client = fixture(response(mixed, { Link }), response([]), response([issue(5)]));
        const { issues } = await fetchGitHubContext(repository, client);
        assert.deepEqual(issues.items.map(item => item.number), [5], Link);
        assert.equal(issues.status, 'ok');
        assert.equal(client.calls.length, 3);
        assert.equal(client.calls[2].url, api + '/issues?state=open&sort=updated&direction=desc&per_page=30&page=2');
    }
});

test('F21-R01 ignores next in targets, quoted titles and unrelated relations', async () => {
    const Link = '<https://example.invalid/;rel=next>; title="a,b; rel=next"; rel="prev last", <other>; rel="next-page"';
    const client = fixture(response([], { Link }), response([]));
    const { issues } = await fetchGitHubContext(repository, client);
    assert.equal(client.calls.length, 2);
    assert.equal(issues.status, 'ok');
});

test('F21-R01 malformed pagination preserves verified items without claiming coverage', async () => {
    for (const Link of ['<page>; rel="next', '<page>; rel=', '<page>; rel=prev; rel=next', '<page>; title="unknown"', 'broken']) {
        const client = fixture(response([issue(3)], { Link }), response([], { Link }));
        const { issues, pullRequests } = await fetchGitHubContext(repository, client);
        assert.equal(client.calls.length, 2);
        assert.deepEqual(issues.items.map(item => item.number), [3]);
        assert.equal(issues.status, 'incomplete', Link);
        assert.equal(issues.error, 'invalid_response');
        assert.deepEqual(pullRequests, { status: 'incomplete', items: [], error: 'invalid_response' });
    }
});

for (const relation of [
    '=next', '"next,prev"', '"next;"', '"next prev!"',
    '"https://untrusted.invalid/%ZZ"', '"https://untrusted.invalid/<bad>"',
    '"https://untrusted.invalid/|"', '"next https://untrusted.invalid/%ZZ"',
    '"urn:example:%2"', '"https://example.invalid/a[b]"', '"urn:x#a#b"',
    '"https://untrusted.invalid/a\u00a0"', '"https://untrusted.invalid/a\u00a0next"',
    '"https://untrusted.invalid/a\tnext"', '"\tnext"', '"prev\t"', '"next\u00a0prev"',
    '" next"', '"next "', '\u00a0next', 'next\u00a0',
    '"foo://[v1.ab]/x"', '"next foo://[v1.ab]/x"',
]) {
    test('F21-R05 rejects invalid or unsupported rel=' + JSON.stringify(relation) + ' without guessing a page', async () => {
        const Link = '<https://example.invalid/page/99>; rel=' + relation;
        const client = fixture(
            response([issue(9, { pull_request: {} })], { Link }),
            response([pull(9)]),
            response([issue(5)]),
        );
        const { issues, pullRequests } = await fetchGitHubContext(repository, client);
        assert.deepEqual(issues, { status: 'incomplete', error: 'invalid_response', items: [] });
        assert.equal(pullRequests.status, 'ok');
        assert.equal(pullRequests.items[0].number, 9);
        assert.deepEqual(client.calls.map(call => call.url), [
            api + '/issues?state=open&sort=updated&direction=desc&per_page=30&page=1',
            api + '/pulls?state=open&sort=updated&direction=desc&per_page=11&page=1',
        ]);
    });
}

test('F21-R05 accepts escaped extension URIs alongside a next relation', async () => {
    const Link = '<https://untrusted.invalid/>;\tREL\t=\t"urn:example:a%2Fb   NeXt https://[::1]/a,b;c?q=%25#part"';
    const client = fixture(response([], { Link }), response([]), response([issue(2)]));
    const { issues } = await fetchGitHubContext(repository, client);
    assert.equal(issues.status, 'ok');
    assert.equal(issues.items[0].number, 2);
    assert.equal(client.calls.length, 3);
    assert.equal(client.calls[2].url, api + '/issues?state=open&sort=updated&direction=desc&per_page=30&page=2');
});

test('F21-R05 keeps verified pages and stops only the section with malformed relations', async () => {
    const bad = { Link: '<page>; rel=next, <last>; rel="next;"' };
    const client = fixture(response([issue(1)], next), response([pull(4)], bad), response([issue(2)], bad));
    const { issues, pullRequests } = await fetchGitHubContext(repository, client);
    assert.equal(client.calls.length, 3);
    assert.deepEqual(issues.items.map(item => item.number), [2, 1]);
    assert.deepEqual(pullRequests.items.map(item => item.number), [4]);
    for (const section of [issues, pullRequests]) {
        assert.equal(section.status, 'incomplete');
        assert.equal(section.error, 'invalid_response');
    }
});

test('F21-R05 valid non-next relations and quoted parameters do not trigger pagination', async () => {
    const Link = '<page>; title="next,prev;"; rel="prev last next-page https://example.invalid/next"';
    const client = fixture(response([], { Link }), response([]));
    const { issues } = await fetchGitHubContext(repository, client);
    assert.deepEqual(issues, { status: 'ok', error: null, items: [] });
    assert.equal(client.calls.length, 2);
});

test('GitHub never reports an empty issue list when pagination is exhausted', async () => {
    const reordered = { Link: '<https://example.invalid/page/99>; type="application/json"; rel="next"' };
    const mixed = start => response(Array.from({ length: 30 }, (_, i) => issue(start + i, { pull_request: {} })), reordered);
    const client = fixture(mixed(1), response([]), mixed(31), mixed(61));
    const result = await fetchGitHubContext(repository, client);
    assert.equal(client.calls.length, 4);
    assert.deepEqual(result.issues, { status: 'incomplete', items: [], error: 'limit_reached' });
    assert.deepEqual(result.pullRequests, { status: 'ok', items: [], error: null });
    const end = fixture(response([issue(1, { pull_request: {} })]), response([]));
    assert.deepEqual((await fetchGitHubContext(repository, end)).issues, result.pullRequests);
});

test('F21-R04 recovers both lists independently of malformed record position', async () => {
    for (const index of [0, 1, 2]) {
        const issues = [issue(1), issue(2)];
        const pulls = [pull(3), pull(4)];
        issues.splice(index, 0, null);
        pulls.splice(index, 0, { ...pull(2), base: { repo: { full_name: 'foreign/repo' } } });
        const client = fixture(response(issues, next), response(pulls));
        const result = await fetchGitHubContext(repository, client);
        assert.equal(client.calls.length, 2);
        for (const [section, numbers] of [[result.issues, [2, 1]], [result.pullRequests, [4, 3]]]) {
            assert.equal(section.status, 'incomplete');
            assert.equal(section.error, 'invalid_response');
            assert.deepEqual(section.items.map(item => item.number), numbers);
        }
    }
});

test('F21-R04 distinguishes valid PR markers from malformed markers and unusable titles', async () => {
    const marker = issue(9, { pull_request: {} });
    const invalid = [
        null, [], false, 3, 'text',
        ...[null, [], 'url', 0, false].map(value => issue(1, { pull_request: value })),
        ...['', ' \t\n', '\x1b[31m\x00\x1b[0m', '\u200b\u202e'].map(title => issue(1, { title })),
    ];
    for (const record of invalid) {
        for (const records of [[record], [record, marker]]) {
            const client = fixture(response(records, next), response([pull(9)]));
            const result = await fetchGitHubContext(repository, client);
            assert.equal(client.calls.length, 2);
            assert.deepEqual(result.issues, {
                status: records.length === 1 ? 'unavailable' : 'incomplete', items: [], error: 'invalid_response',
            });
            assert.equal(result.pullRequests.status, 'ok');
        }
    }
});

test('F21-R04 preserves earlier pages, deduplicates and stops only the affected list', async () => {
    const client = fixture(
        response([issue(1), issue(2)], next),
        response([null, pull(2)]),
        response([issue(1), issue(3, { repository_url: api + 'x' }), issue(4), issue(2)], next),
    );
    const result = await fetchGitHubContext(repository, client);
    assert.equal(client.calls.length, 3);
    assert.deepEqual(result.issues.items.map(item => item.number), [4, 1]);
    assert.deepEqual(result.pullRequests.items.map(item => item.number), [2]);
    for (const section of [result.issues, result.pullRequests]) {
        assert.equal(section.status, 'incomplete');
        assert.equal(section.error, 'invalid_response');
    }
});

test('F21-R04 validation failure takes precedence over confirmed display truncation', async () => {
    const records = Array.from({ length: 11 }, (_, index) => issue(index + 1));
    const client = fixture(response([null, ...records], next), response([]));
    const { issues } = await fetchGitHubContext(repository, client);
    assert.equal(client.calls.length, 2);
    assert.equal(issues.status, 'incomplete');
    assert.equal(issues.error, 'invalid_response');
    assert.deepEqual(issues.items.map(item => item.number), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
});

test('GitHub rejects foreign, closed and malformed records without losing verified pages', async () => {
    for (const fields of [{ repository_url: api + 'x' }, { state: 'closed' }, { number: 0 }, { title: null }, { updated_at: 'bad' }]) {
        const client = fixture(response([issue(1)], next), response([]), response([issue(2, fields)]));
        const { issues, pullRequests } = await fetchGitHubContext(repository, client);
        assert.equal(issues.status, 'incomplete');
        assert.equal(issues.error, 'invalid_response');
        assert.deepEqual(issues.items.map(item => item.number), [1]);
        assert.equal(pullRequests.status, 'ok');
    }
});

test('GitHub resolves overlapping numbers as PRs before deciding to stop paging', async () => {
    const client = fixture(
        response(Array.from({ length: 11 }, (_, i) => issue(i + 1)), next),
        response([pull(11)]),
        response([issue(1)]),
    );
    const { issues, pullRequests } = await fetchGitHubContext(repository, client);
    assert.equal(client.calls.length, 3);
    assert.equal(issues.status, 'ok');
    assert.equal(issues.items.length, 10);
    assert.ok(issues.items.every(item => item.number !== 11));
    assert.equal(pullRequests.items[0].number, 11);
});

test('GitHub keeps independent results and stops on shared rate limits or cancellation', async () => {
    const client = fixture(response([issue(1)], next), response({}, {}, 429));
    const result = await fetchGitHubContext(repository, client);
    assert.equal(client.calls.length, 2);
    assert.equal(result.issues.status, 'incomplete');
    assert.equal(result.issues.error, 'rate_limited');
    assert.equal(result.pullRequests.status, 'unavailable');
    const redirect = fixture(response({}, { Location: 'https://evil.invalid' }, 301), response([pull(2)]));
    const partial = await fetchGitHubContext(repository, redirect);
    assert.equal(partial.issues.error, 'redirect');
    assert.equal(partial.pullRequests.status, 'ok');
    const cancelled = fixture();
    await assert.rejects(fetchGitHubContext(repository, { ...cancelled, signal: AbortSignal.abort() }), { name: 'AbortError' });
    assert.equal(cancelled.calls.length, 0);
});

test('GitHub classifies HTTP failures and keeps the other list available', async () => {
    for (const [status, error] of [
        [401, 'access_denied'], [403, 'access_denied'], [404, 'not_found'],
        [301, 'redirect'], [302, 'redirect'], [307, 'redirect'], [308, 'redirect'],
        [410, 'service_error'], [422, 'service_error'], [500, 'service_error'], [503, 'service_error'],
    ]) {
        const headers = { Location: 'https://evil.invalid/', 'Retry-After': 'not a delay' };
        const client = fixture(response({ message: 'Bad credentials (expired)' }, headers, status), response([pull(5)]));
        const result = await fetchGitHubContext(repository, client);
        assert.deepEqual(result.issues, { status: 'unavailable', items: [], error }, String(status));
        assert.equal(result.pullRequests.status, 'ok');
        assert.equal(client.calls.length, 2);
        assert.equal(client.calls[1].url.startsWith(api + '/pulls?'), true);
        assert.doesNotMatch(JSON.stringify(result), /expired|evil\.invalid/);
    }
});

test('GitHub stops immediately for primary and secondary limits, including on a successful last read', async () => {
    for (const [status, headers, message] of [
        [403, { 'X-RateLimit-Remaining': '0' }, 'quota exhausted'],
        [403, { 'Retry-After': '60' }, 'slow down'],
        [403, {}, 'You have exceeded a secondary rate limit.'],
        [429, {}, 'slow down'],
        [200, { 'X-RateLimit-Remaining': '0' }, ''],
    ]) {
        const client = fixture(response(status === 200 ? [issue(2)] : { message }, headers, status));
        const result = await fetchGitHubContext(repository, client);
        assert.equal(client.calls.length, 1);
        assert.equal(result.issues.status, status === 200 ? 'ok' : 'unavailable');
        assert.equal(result.issues.error, status === 200 ? null : 'rate_limited');
        assert.equal(result.pullRequests.error, 'rate_limited');
    }
});

test('GitHub isolates DNS, connection and mid-stream failures without leaking errors', async () => {
    for (const code of ['ENOTFOUND', 'ECONNREFUSED', 'ECONNRESET']) {
        let calls = 0;
        const result = await fetchGitHubContext(repository, {
            transport: async () => {
                calls++;
                if (calls === 1) return response([issue(7)], next);
                if (calls === 2) return response([pull(9)]);
                const error = Object.assign(new Error('private network details'), { code });
                if (code !== 'ECONNRESET') throw error;
                return new Response(new ReadableStream({ pull(controller) { controller.error(error); } }));
            },
        });
        assert.equal(calls, 3);
        assert.equal(result.issues.error, 'network');
        assert.equal(result.issues.status, 'incomplete');
        assert.equal(result.issues.items[0].number, 7);
        assert.equal(result.pullRequests.status, 'ok');
        assert.doesNotMatch(JSON.stringify(result), /private network/);
    }
});

test('GitHub rejects malformed payloads, invalid UTF-8 and foreign PRs', async () => {
    const corrupt = Buffer.from(JSON.stringify([issue(1)]));
    corrupt[corrupt.indexOf('Title')] = 255;
    for (const bad of [
        new Response(null), new Response('[{'), new Response(corrupt), response({ items: [] }),
        response([null]), response(Array(31).fill(issue(1))), response([issue(2, { updated_at: '2026-02-30T00:00:00Z' })]),
    ]) {
        const client = fixture(bad, response([{ ...pull(2), base: { repo: { full_name: 'other/repo' } } }]));
        const result = await fetchGitHubContext(repository, client);
        for (const section of [result.issues, result.pullRequests]) {
            assert.deepEqual(section, { status: 'unavailable', items: [], error: 'invalid_response' });
        }
    }
});

test('GitHub strips terminal sequences, direction overrides and line breaks from titles', async () => {
    const title = '\x1b]8;;https://evil.invalid\x07link\x1b]8;;\x07\x1b[31mred\x1b[0m\u202eabc\r\nx\u2028y\u2029z';
    const client = fixture(response([issue(1, { title })]), response([{ ...pull(2), title }]));
    const result = await fetchGitHubContext(repository, client);
    for (const section of [result.issues, result.pullRequests]) {
        assert.equal(section.items[0].title, 'linkredabc x y z');
    }
});

function mockDeadlines(t) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.mock.method(AbortSignal, 'timeout', ms => {
        const controller = new AbortController();
        setTimeout(() => controller.abort(), ms);
        return controller.signal;
    });
}

test('GitHub aborts an eight-second request and still tries the independent section', async t => {
    mockDeadlines(t);
    let calls = 0;
    const result = await fetchGitHubContext(repository, {
        transport: async (url, { signal }) => {
            if (++calls === 2) return response([pull(1)]);
            t.mock.timers.tick(7999);
            assert.equal(signal.aborted, false);
            t.mock.timers.tick(1);
            signal.throwIfAborted();
            return response([]);
        },
    });
    assert.equal(result.issues.error, 'timeout');
    assert.equal(result.pullRequests.status, 'ok');
    assert.equal(calls, 2);
});

test('GitHub enforces the shared 20-second deadline during a body read', async t => {
    mockDeadlines(t);
    let calls = 0;
    const result = await fetchGitHubContext(repository, {
        transport: async (url, { signal }) => {
            if (++calls <= 2) {
                t.mock.timers.tick(7000);
                return calls === 1 ? response([issue(1)], next) : response([pull(2)]);
            }
            return new Response(new ReadableStream({
                pull(controller) {
                    t.mock.timers.tick(5999);
                    assert.equal(signal.aborted, false);
                    t.mock.timers.tick(1);
                    controller.enqueue(Buffer.from('[]'));
                    controller.close();
                },
            }), { headers: next });
        },
    });
    assert.equal(calls, 3);
    assert.equal(result.issues.error, 'timeout');
    assert.equal(result.issues.status, 'incomplete');
    assert.equal(result.issues.items[0].number, 1);
    assert.equal(result.pullRequests.status, 'ok');
});

const pageBytes = 4 * 1024 * 1024;

function sizedPage(size, headers = {}) {
    return new Response('[]'.padEnd(size), { headers });
}

test('GitHub stops reading at the per-page decoded byte cap despite a small Content-Length', async () => {
    let cancelled = false;
    let chunks = 0;
    const body = new ReadableStream({
        pull(controller) {
            chunks++;
            controller.enqueue(Buffer.alloc(chunks === 1 ? pageBytes : 1, 32));
            if (chunks === 3) controller.close();
        },
        cancel() { cancelled = true; },
    }, { highWaterMark: 0 });
    const client = fixture(new Response(body, { headers: { 'Content-Length': '2' } }), response([]));
    const result = await fetchGitHubContext(repository, client);
    assert.equal(result.issues.error, 'limit_reached');
    assert.equal(result.pullRequests.status, 'ok');
    assert.equal(chunks, 2);
    assert.equal(cancelled, true);
});

test('GitHub permits exactly 12 MiB and stops before or during a fourth read on exhaustion', async () => {
    for (const spare of [0, 1, 2]) {
        const client = fixture(sizedPage(pageBytes, next), sizedPage(pageBytes), sizedPage(pageBytes - spare, next), response([]));
        const result = await fetchGitHubContext(repository, client);
        assert.equal(client.calls.length, spare ? 4 : 3);
        assert.equal(result.pullRequests.status, 'ok');
        assert.equal(result.issues.status, spare === 2 ? 'ok' : 'incomplete');
        assert.equal(result.issues.error, spare === 2 ? null : 'limit_reached');
    }
});

test('GitHub interruption during streaming discards the report and cancels further calls', async () => {
    const abort = new AbortController();
    let calls = 0;
    await assert.rejects(fetchGitHubContext(repository, {
        signal: abort.signal,
        transport: async () => {
            calls++;
            return new Response(new ReadableStream({
                pull(controller) {
                    abort.abort();
                    controller.enqueue(Buffer.from('[]'));
                    controller.close();
                },
            }));
        },
    }), { name: 'AbortError' });
    assert.equal(calls, 1);
});
