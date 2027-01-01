import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const LOCK_STALE_MS = 30000;
const OWNER = /^([1-9]\d{0,9})\.[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export function readJsonFile(filePath, fallback) {
    try {
        const value = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        return { exists: true, valid: true, value };
    } catch (error) {
        if (error.code === 'ENOENT') return { exists: false, valid: true, value: fallback };
        return { exists: true, valid: false, value: null };
    }
}

function removeEmptyDirectory(directory) {
    try {
        fs.rmdirSync(directory);
    } catch (error) {
        // A successor publishes a nonempty directory. Never remove its contents.
        if (!['ENOENT', 'ENOTEMPTY', 'EEXIST', 'ENOTDIR'].includes(error.code)) throw error;
    }
}

function recoverAbandonedLock(directory) {
    const stat = fs.lstatSync(directory, { throwIfNoEntry: false });
    if (!stat) return true;
    if (Date.now() - stat.mtimeMs <= LOCK_STALE_MS) return false;
    if (stat.isFile() && stat.size === 0) {
        // Older Catnip versions created empty lock files without owner metadata.
        fs.unlinkSync(directory);
        return true;
    }
    if (!stat.isDirectory()) return false;
    const entries = fs.readdirSync(directory, { withFileTypes: true });
    if (entries.length > 1) return false;
    if (entries.length === 1) {
        const match = OWNER.exec(entries[0].name);
        if (!match || !entries[0].isFile()) return false;
        try {
            process.kill(Number(match[1]), 0);
            return false;
        } catch (error) {
            if (error.code !== 'ESRCH') return false;
        }
        // Two reclaimers can observe the same dead PID. Only unlink that exact token.
        fs.unlinkSync(path.join(directory, entries[0].name));
    }
    removeEmptyDirectory(directory);
    return true;
}

export function withJsonFileLock(filePath, action) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const directory = `${filePath}.lock`;
    const owner = `${process.pid}.${randomUUID()}`;
    const staging = `${directory}.${owner}`;
    const marker = path.join(directory, owner);
    const busy = () => new Error(`Storage is busy: ${filePath}`);
    try {
        if (!recoverAbandonedLock(directory)) throw busy();
    } catch (error) {
        if (['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code)) throw busy();
        throw error;
    }

    // Publish ownership atomically. A populated directory cannot replace another populated directory.
    fs.mkdirSync(staging, { mode: 0o700 });
    try {
        fs.writeFileSync(path.join(staging, owner), '', { flag: 'wx', mode: 0o600 });
        fs.renameSync(staging, directory);
    } catch (error) {
        fs.rmSync(path.join(staging, owner), { force: true });
        removeEmptyDirectory(staging);
        if (fs.existsSync(directory)) throw busy();
        throw error;
    }
    try {
        return action(marker);
    } finally {
        fs.rmSync(marker, { force: true });
        removeEmptyDirectory(directory);
    }
}

export function writeJsonFile(filePath, value) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    return withJsonFileLock(filePath, (marker) => {
        const state = readJsonFile(filePath, null);
        if (!state.valid) throw new Error(`Storage file is invalid and was preserved: ${filePath}`);
        return writeJsonFileLocked(filePath, value, marker);
    });
}

export function writeJsonFileLocked(filePath, value, marker) {
    // Never recreate a lost marker. The rename source itself proves ownership.
    fs.writeFileSync(marker, JSON.stringify(value, null, 2), { encoding: 'utf8', flag: 'r+' });
    try {
        fs.renameSync(marker, filePath);
    } catch (error) {
        if (error.code !== 'EEXIST' && error.code !== 'EPERM') throw error;
        fs.copyFileSync(marker, filePath);
    }
}
