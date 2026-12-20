import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const CONFIG_PATH = path.join(os.homedir(), '.catniprc.json');
const LOCK_STALE_MS = 30000;

function readConfigState(filePath) {
    if (!fs.existsSync(filePath)) {
        return { exists: false, valid: true, value: {} };
    }

    try {
        const value = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            return { exists: true, valid: false, value: null };
        }
        return { exists: true, valid: true, value };
    } catch {
        return { exists: true, valid: false, value: null };
    }
}

function writeAtomically(filePath, content) {
    const tempPath = path.join(path.dirname(filePath), `.${path.basename(filePath)}.${process.pid}.tmp`);
    fs.writeFileSync(tempPath, content, { encoding: 'utf8', flag: 'wx' });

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

function withConfigLock(filePath, action) {
    const lockPath = `${filePath}.lock`;
    let lockHandle;

    try {
        try {
            lockHandle = fs.openSync(lockPath, 'wx');
        } catch (error) {
            if (error.code === 'EEXIST') {
                try {
                    const age = Date.now() - fs.statSync(lockPath).mtimeMs;
                    if (age > LOCK_STALE_MS) {
                        fs.rmSync(lockPath, { force: true });
                        lockHandle = fs.openSync(lockPath, 'wx');
                    }
                } catch {
                    // The lock remains owned by another writer.
                }
            }

            if (lockHandle === undefined) {
                throw new Error(`Configuration is busy: ${filePath}`);
            }
        }

        return action();
    } finally {
        if (lockHandle !== undefined) fs.closeSync(lockHandle);
        if (lockHandle !== undefined) fs.rmSync(lockPath, { force: true });
    }
}

export function readConfig(filePath = CONFIG_PATH) {
    const state = readConfigState(filePath);
    return state.valid ? state.value : false;
}

export function writeConfig(data, filePath = CONFIG_PATH) {
    return withConfigLock(filePath, () => {
        const state = readConfigState(filePath);
        if (!state.valid) {
            throw new Error(`Configuration file is invalid and was preserved: ${filePath}`);
        }

        writeAtomically(filePath, JSON.stringify({ ...state.value, ...data }));
    });
}

export function resetProjectsRoot(filePath = CONFIG_PATH) {
    return withConfigLock(filePath, () => {
        const state = readConfigState(filePath);
        if (!state.valid) {
            throw new Error(`Configuration file is invalid and was preserved: ${filePath}`);
        }

        const data = state.value;
        delete data.projectsRoot;
        writeAtomically(filePath, JSON.stringify(data, null));
        return data;
    });
}
