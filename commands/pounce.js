import { spawn } from 'node:child_process';

import { resolveProject } from '../lib/registry.js';
import { readSettings } from '../lib/settings.js';
import { sanitizeText } from '../lib/output.js';

export function pounceAction(identifier, { spawnImpl = spawn, registryPath, settingsPath } = {}) {
    try {
        const project = resolveProject(identifier, registryPath);
        const settings = readSettings(settingsPath);
        if (!settings?.editor?.command) throw new Error('Configure an editor before using pounce.');
        const child = spawnImpl(settings.editor.command, [...settings.editor.args, project.path], {
            cwd: project.path,
            shell: false,
            stdio: 'inherit',
        });
        child.on?.('error', (error) => {
            console.error(sanitizeText(`Unable to open editor: ${error.message}`));
            process.exitCode = 1;
        });
        return child;
    } catch (error) {
        console.error(sanitizeText(error.message));
        process.exitCode = 2;
        return null;
    }
}
