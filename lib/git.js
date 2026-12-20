import { execFileSync } from 'node:child_process';

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_MAX_BUFFER = 64 * 1024;

export function runGit(project, args, {
    execFileSyncImpl = execFileSync,
    timeout = DEFAULT_TIMEOUT_MS,
    maxBuffer = DEFAULT_MAX_BUFFER,
} = {}) {
    try {
        const value = execFileSyncImpl('git', ['-C', project, ...args], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
            timeout,
            maxBuffer,
        }).trim();

        return { ok: true, value };
    } catch {
        return { ok: false, value: '' };
    }
}
