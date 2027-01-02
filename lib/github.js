import { stripVTControlCharacters } from 'node:util';

import { sanitizeText } from './output.js';

const API = 'https://api.github.com/repos/';
const PAGE_BYTES = 4 * 1024 * 1024;
const DISPLAY_LIMIT = 10;

export function isGitHubRepository(repository) {
    return typeof repository === 'string' && /^[a-zA-Z0-9-]+\/(?!\.{1,2}$)[a-zA-Z0-9._-]+$/.test(repository);
}

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalize(record, repository, pulls) {
    if (!isRecord(record)) return null;
    if (!pulls && Object.hasOwn(record, 'pull_request') && !isRecord(record.pull_request)) return null;
    const { number, title, updated_at: updatedAt } = record;
    const identity = pulls ? record.base?.repo?.full_name : record.repository_url;
    const expected = pulls ? repository : API + repository;
    if (typeof identity !== 'string' || identity.toLowerCase() !== expected.toLowerCase()
        || record.state !== 'open' || !Number.isSafeInteger(number) || number < 1
        || typeof title !== 'string' || typeof updatedAt !== 'string'
        || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(updatedAt)
        || !Number.isFinite(Date.parse(updatedAt))
        || new Date(updatedAt).toISOString().slice(0, 19) !== updatedAt.slice(0, 19)) {
        return null;
    }
    const cleanTitle = sanitizeText(stripVTControlCharacters(title)).replace(/\p{Bidi_Control}/gu, '').replace(/[\n\u2028\u2029]/g, ' ');
    if (!/[^\s\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cs}\p{Mn}\p{Me}]/u.test(cleanTitle)) return null;
    return {
        number,
        title: cleanTitle,
        url: `https://github.com/${repository}/${pulls ? 'pull' : 'issues'}/${number}`,
        updatedAt,
    };
}

function httpError(status) {
    if (status === 429) return 'rate_limited';
    if (status === 401 || status === 403) return 'access_denied';
    if (status === 404) return 'not_found';
    if (status >= 300 && status < 400) return 'redirect';
    return 'service_error';
}

function retrySeconds(headers) {
    const value = headers.get('retry-after');
    if (/^\d+$/.test(value) && Number.isSafeInteger(Number(value))) return Number(value);
    return null;
}

function isExtensionRelation(token) {
    // URL parsing alone can normalize forbidden characters and accept broken escapes.
    if (/[^a-z0-9._~:/?#\[\]@!$&'()*+,;=%-]|%(?![0-9a-f]{2})/.test(token)) return false;
    const parts = /^([a-z][a-z0-9+.-]*):(?:\/\/([^/?#]*))?([^\[\]#]*)(?:#[^\[\]#]*)?$/.exec(token);
    if (!parts) return false;
    const [, scheme, authority] = parts;
    if ((scheme === 'http' || scheme === 'https') && !authority) return false;
    if (authority && !/^(?:[^@\[\]]*@)?(?:\[[^\[\]]+\]|[^@:\[\]]*)(?::\d*)?$/.test(authority)) return false;
    // Keep unsupported hosts (including IPvFuture) as unknown coverage.
    return URL.canParse(token);
}

// Inspect relations only. Targets never supply request URLs. Null means unknown coverage.
function hasNextPage(link) {
    if (link === null) return false;
    let next = false;
    while (true) {
        const target = /^[ \t]*<[^<>\s]+>[ \t]*/.exec(link);
        if (!target) return null;
        link = link.slice(target[0].length);
        let relation;
        while (link.startsWith(';')) {
            // Consume a whole quoted value so commas and semicolons inside it stay data.
            const param = /^;[ \t]*([\w!#$%&'*+.^|~-]+)[ \t]*(?:=[ \t]*("(?:[^"\\]|\\.)*"|[^\s,;"]+)[ \t]*)?/.exec(link);
            if (!param) return null;
            link = link.slice(param[0].length);
            if (param[1].toLowerCase() !== 'rel') continue;
            if (relation !== undefined || !param[2]) return null;
            // Only ASCII spaces separate relations. Empty edge tokens are invalid.
            relation = param[2].replace(/^"|"$/g, '');
            if (/[^\x20-\x7e]/.test(relation)) return null;
            for (const token of relation.toLowerCase().split(/ +/)) {
                // A relation is a name or an absolute extension URI. Never dereference it.
                if (!/^[a-z][a-z0-9.-]*$/.test(token) && !isExtensionRelation(token)) return null;
                if (token === 'next') next = true;
            }
        }
        if (!relation) return null;
        if (!link) return next;
        if (!link.startsWith(',')) return null;
        link = link.slice(1);
    }
}

async function readPage(url, transport, budget, signal) {
    const response = await transport(url, {
        method: 'GET',
        headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': 'catnip-cli',
            'X-GitHub-Api-Version': '2026-03-10',
        },
        redirect: 'manual',
        credentials: 'omit',
        signal,
    });
    const { status, headers, body } = response;
    const exhausted = headers.get('x-ratelimit-remaining') === '0';
    if (exhausted) budget.stop = 'rate_limited';
    const retry = retrySeconds(headers);
    if (exhausted || status === 403 || status === 429) {
        const reset = headers.get('x-ratelimit-reset');
        const delay = /^\d{1,10}$/.test(reset) ? Number(reset) - Math.floor(Date.now() / 1000) : 0;
        budget.retry = retry ?? (delay > 0 ? delay : null);
    }
    if (status === 403 && (exhausted || retry !== null)) return { error: 'rate_limited' };
    if (status !== 200 && status !== 403) return { error: httpError(status) };
    if (!body) return { error: status === 403 ? 'access_denied' : 'invalid_response' };

    const chunks = [];
    let bytes = 0;
    for await (const chunk of body) {
        signal.throwIfAborted();
        bytes += chunk.byteLength;
        budget.remaining -= chunk.byteLength;
        if (bytes > PAGE_BYTES || budget.remaining < 0) return { error: 'limit_reached' };
        chunks.push(chunk);
    }
    const bytesRead = Buffer.concat(chunks);
    if (status === 403) {
        return { error: /secondary rate limit/i.test(bytesRead.toString('utf8')) ? 'rate_limited' : 'access_denied' };
    }
    try {
        const records = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytesRead));
        return { records, next: hasNextPage(headers.get('link')) };
    } catch {
        return { error: 'invalid_response' };
    }
}

function section(items, page, readAny) {
    let error = page.error ?? null;
    if (page.next === null) error = 'invalid_response';
    if (page.next && items.size <= DISPLAY_LIMIT) error = 'limit_reached';
    const sorted = [...items.values()].sort((a, b) =>
        Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.number - a.number);
    const status = error
        ? (readAny ? 'incomplete' : 'unavailable')
        : (sorted.length > DISPLAY_LIMIT ? 'limited' : 'ok');
    return { status, items: sorted.slice(0, DISPLAY_LIMIT), error };
}

// The caller supplies a fetch-compatible transport only after consent. No ambient network fallback.
export async function fetchGitHubContext(repository, { transport, signal, onRateLimit } = {}) {
    if (!isGitHubRepository(repository)) throw new TypeError('Invalid GitHub repository');
    if (typeof transport !== 'function') throw new TypeError('GitHub transport required');

    const deadline = AbortSignal.timeout(20000);
    const budget = { remaining: 3 * PAGE_BYTES, stop: null };
    const issues = new Map();
    const pulls = new Map();

    async function page(resource, index) {
        signal?.throwIfAborted();
        if (budget.stop) return { error: budget.stop };
        if (budget.remaining <= 0) return { error: 'limit_reached' };
        if (deadline.aborted) return { error: 'timeout' };

        const isPull = resource === 'pulls';
        const size = isPull ? 11 : 30;
        const url = `${API}${repository}/${resource}?state=open&sort=updated&direction=desc&per_page=${size}&page=${index}`;
        const controller = new AbortController();
        const signals = [controller.signal, deadline, AbortSignal.timeout(8000)];
        if (signal) signals.push(signal);
        const request = AbortSignal.any(signals);
        let result;
        try {
            result = await readPage(url, transport, budget, request);
            request.throwIfAborted();
        } catch {
            signal?.throwIfAborted();
            return { error: request.aborted ? 'timeout' : 'network' };
        } finally {
            controller.abort();
        }
        if (result.error === 'rate_limited') budget.stop = result.error;
        if (result.error) return result;
        if (!Array.isArray(result.records) || result.records.length > size) return { error: 'invalid_response' };

        const items = isPull ? pulls : issues;
        let verified = 0;
        for (const record of result.records) {
            const item = normalize(record, repository, isPull);
            if (!item) continue;
            verified++;
            if (!isPull && Object.hasOwn(record, 'pull_request')) continue;
            if (isPull) issues.delete(item.number);
            if (!isPull && pulls.has(item.number)) continue;
            const previous = items.get(item.number);
            if (!previous || Date.parse(item.updatedAt) > Date.parse(previous.updatedAt)) {
                items.set(item.number, item);
            }
        }
        if (verified < result.records.length) {
            // A mixed page establishes partial coverage even if only PR markers were valid.
            return verified ? { next: null } : { error: 'invalid_response' };
        }
        return { next: result.next };
    }

    let issuePage = await page('issues', 1);
    const readIssues = !issuePage.error;
    const pullPage = await page('pulls', 1);
    for (let index = 2; issuePage.next && issues.size <= DISPLAY_LIMIT && index <= 3; index++) {
        issuePage = await page('issues', index);
    }
    signal?.throwIfAborted();
    if (budget.stop === 'rate_limited' && budget.retry != null) onRateLimit?.(budget.retry);
    return {
        schemaVersion: 1,
        repository,
        issues: section(issues, issuePage, readIssues || issues.size > 0),
        pullRequests: section(pulls, pullPage, !pullPage.error || pulls.size > 0),
    };
}
