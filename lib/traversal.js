import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import fsSync from 'node:fs';
import path from 'node:path';

import ignore from 'ignore';
import { isExtensionSupported } from 'leasot';

import { IGNORED_DIRS } from './activity.js';

const DEFAULT_MAX_FILE_SIZE = 1024 * 1024;
const DEFAULT_MAX_DEPTH = 32;
const DEFAULT_MAX_FILES = 10000;
const SENSITIVE_NAMES = new Set(['id_rsa', 'id_ed25519', 'credentials', 'credentials.json', 'secrets.json']);
const SENSITIVE_EXTENSIONS = new Set(['.pem', '.key', '.p12', '.pfx', '.der']);

function normalizedRelativePath(root, fullPath) {
    return path.relative(root, fullPath).split(path.sep).join('/');
}

function isSensitiveFile(name) {
    return /^\.env(?:\..*)?$/i.test(name) ||
        SENSITIVE_NAMES.has(name.toLowerCase()) ||
        /(?:credential|secret|password|private[-_]?key)/i.test(name) ||
        SENSITIVE_EXTENSIONS.has(path.extname(name).toLowerCase());
}

export async function collectTextFiles(root, {
    maxFileSize = DEFAULT_MAX_FILE_SIZE,
    maxDepth = DEFAULT_MAX_DEPTH,
    maxFiles = DEFAULT_MAX_FILES,
    history = false,
} = {}) {
    const rules = ignore();
    const gitignorePath = path.join(root, '.gitignore');
    const warnings = [];
    let ignoreText = '';

    if (fsSync.existsSync(gitignorePath)) {
        try {
            ignoreText = await fs.readFile(gitignorePath, 'utf8');
            rules.add(ignoreText);
        } catch {
            warnings.push(`Unable to read ${gitignorePath}.`);
        }
    }

    rules.add([...IGNORED_DIRS]);
    const files = [];

    async function collect(directory, depth) {
        if (depth > maxDepth) {
            warnings.push(`Skipped traversal beyond depth ${maxDepth} at ${normalizedRelativePath(root, directory)}.`);
            return;
        }

        let entries;
        try {
            entries = await fs.readdir(directory, { withFileTypes: true });
        } catch {
            warnings.push(`Unable to read ${directory}.`);
            return;
        }

        for (const entry of entries) {
            if (entry.isSymbolicLink()) continue;

            const fullPath = path.join(directory, entry.name);
            const relativePath = normalizedRelativePath(root, fullPath);
            if (rules.ignores(relativePath)) continue;

            if (entry.isDirectory()) {
                await collect(fullPath, depth + 1);
                continue;
            }

            if (!entry.isFile() || isSensitiveFile(entry.name)) continue;
            if (!isExtensionSupported(path.extname(entry.name))) continue;
            if (files.length >= maxFiles) {
                warnings.push(`Skipped files after reaching the limit of ${maxFiles}.`);
                return;
            }

            try {
                const stats = await fs.stat(fullPath);
                if (stats.size > maxFileSize) {
                    warnings.push(`Skipped oversized file ${relativePath}.`);
                    continue;
                }
            } catch {
                warnings.push(`Unable to inspect ${relativePath}.`);
                continue;
            }

            files.push({ fullPath, relativePath, extension: path.extname(entry.name) });
        }
    }

    await collect(root, 0);
    if (!history) return { files, warnings };
    const traversalId = createHash('sha256').update(JSON.stringify([maxFileSize, maxDepth, maxFiles, ignoreText])).digest('hex');
    return { files, warnings, traversalId };
}

export async function readTextFile(file, warnings) {
    try {
        const content = await fs.readFile(file.fullPath, 'utf8');
        if (content.includes('\0')) {
            warnings.push(`Skipped binary file ${file.relativePath}.`);
            return null;
        }
        return content;
    } catch {
        warnings.push(`Unable to read ${file.relativePath}.`);
        return null;
    }
}
