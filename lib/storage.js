import fs from 'node:fs';
import path from 'node:path';

const LOCK_STALE_MS = 30000;

export function readJsonFile(filePath, fallback) {
    try {
        const value = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        return { exists: true, valid: true, value };
    } catch (error) {
        if (error.code === 'ENOENT') return { exists: false, valid: true, value: fallback };
        return { exists: true, valid: false, value: null };
    }
}

export function withJsonFileLock(filePath, action) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const lockPath = `${filePath}.lock`;
    let handle;

    try {
        try {
            handle = fs.openSync(lockPath, 'wx');
        } catch (error) {
            if (error.code === 'EEXIST') {
                try {
                    if (Date.now() - fs.statSync(lockPath).mtimeMs > LOCK_STALE_MS) {
                        fs.rmSync(lockPath, { force: true });
                        handle = fs.openSync(lockPath, 'wx');
                    }
                } catch {
                    // Keep the lock owned by the other writer.
                }
            }
            if (handle === undefined) throw new Error(`Storage is busy: ${filePath}`);
        }
        return action();
    } finally {
        if (handle !== undefined) fs.closeSync(handle);
        if (handle !== undefined) fs.rmSync(lockPath, { force: true });
    }
}

export function writeJsonFile(filePath, value) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    return withJsonFileLock(filePath, () => {
        const state = readJsonFile(filePath, null);
        if (!state.valid) throw new Error(`Storage file is invalid and was preserved: ${filePath}`);
        return writeJsonFileLocked(filePath, value);
    });
}

export function writeJsonFileLocked(filePath, value) {
        const tempPath = path.join(path.dirname(filePath), `.${path.basename(filePath)}.${process.pid}.tmp`);
        fs.writeFileSync(tempPath, JSON.stringify(value, null, 2), { encoding: 'utf8', flag: 'wx' });
        try {
            fs.renameSync(tempPath, filePath);
        } catch (error) {
            if (error.code !== 'EEXIST' && error.code !== 'EPERM') {
                fs.rmSync(tempPath, { force: true });
                throw error;
            }
            fs.copyFileSync(tempPath, filePath);
            fs.rmSync(tempPath, { force: true });
        }
}
