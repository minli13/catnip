import { createInterface } from 'node:readline';
import stringWidth from 'string-width';

import { fetchGitHubContext, isGitHubRepository } from '../lib/github.js';
import { isInteractiveTerminal, terminalWidth, wrapText } from '../lib/ui/terminal.js';
import { createTheme } from '../lib/ui/theme.js';

export const githubDisclosure = 'Up to four anonymous HTTPS requests to api.github.com for open issues and pull requests (up to ten results each). GitHub sees your IP address and the repository name. No credentials or local project data are sent. Nothing is saved.';

const reasons = {
    access_denied: 'GitHub denied access.',
    not_found: 'Repository missing or inaccessible.',
    rate_limited: 'GitHub rate limit reached. Try again later.',
    redirect: 'GitHub redirected the request. Check the repository name.',
    service_error: 'GitHub could not serve the request.',
    network: 'Cannot reach GitHub. Check your connection.',
    timeout: 'The request timed out.',
    invalid_response: 'GitHub returned unexpected data.',
    limit_reached: 'The retrieval limit was reached.',
};

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function wrapItem(item, width) {
    const limit = Math.max(1, width);
    const lines = [];
    let line = '';
    let cells = 0;
    for (const word of ('#' + item.number + ' ' + item.title).split(/\s+/)) {
        if (!word) continue;
        const size = stringWidth(word);
        if (line && cells + 1 + size > limit) {
            lines.push(line);
            line = '';
            cells = 0;
        }
        if (size <= limit) {
            cells += size + (line ? 1 : 0);
            line += (line ? ' ' : '') + word;
            continue;
        }
        for (const { segment } of graphemes.segment(word)) {
            const span = stringWidth(segment);
            if (line && cells + span > limit) {
                lines.push(line);
                line = '';
                cells = 0;
            }
            // A single wide grapheme cannot fit in a one-cell terminal.
            line += span > limit ? '?' : segment;
            cells += span > limit ? 1 : span;
        }
    }
    return [...lines, line].join('\n');
}

function confirmRead(signal) {
    const input = createInterface({ input: process.stdin, terminal: false });
    return new Promise(resolve => {
        signal.addEventListener('abort', () => input.close(), { once: true });
        input.once('close', () => resolve(false));
        input.once('line', answer => {
            resolve(/^(y|yes)$/i.test(answer.trim()));
            input.close();
        });
        process.stdout.write('Continue? [y/N] ');
    });
}

export async function githubAction(repository, options = {}, {
    interactive = isInteractiveTerminal,
    confirm = confirmRead,
    transport = globalThis.fetch,
    width = terminalWidth(),
} = {}) {
    const wrap = text => wrapText(text, width);
    if (!isGitHubRepository(repository)) {
        console.error(wrap('Use a public GitHub repository in owner/repository form.'));
        process.exitCode = 2;
        return;
    }
    if (!options.yes && (options.json || !interactive())) {
        console.error(wrap('GitHub access requires --yes in JSON or non-interactive mode. See catnip github --help.'));
        process.exitCode = 2;
        return;
    }

    const controller = new AbortController();
    const interrupt = () => controller.abort();
    process.once('SIGINT', interrupt);
    let result;
    let retrySeconds;
    try {
        if (!options.yes) {
            console.log(wrap('Public GitHub repository: ' + repository));
            console.log(wrap(githubDisclosure));
            const approved = await confirm(controller.signal);
            controller.signal.throwIfAborted();
            if (approved !== true) return;
        }
        result = await fetchGitHubContext(repository, {
            transport,
            signal: controller.signal,
            onRateLimit: seconds => { retrySeconds = seconds; },
        });
    } catch (error) {
        if (!controller.signal.aborted) throw error;
        process.exitCode = 130;
        return;
    } finally {
        process.off('SIGINT', interrupt);
    }

    const theme = createTheme({ color: process.stdout.isTTY ? undefined : false });
    if (options.json) {
        console.log(JSON.stringify(result));
    } else {
        console.log(theme.heading(wrap('GitHub · ' + repository)));
    }
    for (const [label, section] of [['Open issues', result.issues], ['Open pull requests', result.pullRequests]]) {
        if (!options.json) {
            console.log(theme.heading(wrap(label)));
            for (const item of section.items) console.log(wrapItem(item, width));
            if (section.status === 'ok' && !section.items.length) console.log(wrap('None open.'));
            if (section.status === 'limited') console.log(wrap('Showing ten most recently updated. More available.'));
            if (section.error) console.log(wrap(section.status === 'incomplete' ? 'Results incomplete.' : 'Unavailable.'));
        }
        if (section.error) {
            const reason = section.error === 'rate_limited' && retrySeconds !== undefined
                ? 'GitHub rate limit reached. Retry after ' + retrySeconds + ' seconds.'
                : reasons[section.error];
            console.error(wrap(label + ': ' + reason));
            process.exitCode = 1;
        }
    }
}
