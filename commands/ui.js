import React from 'react';
import { render } from 'ink';

import { pounceAction } from './pounce.js';
import { listProjects } from '../lib/registry.js';
import { updateProject } from '../lib/registry.js';
import { readSettings } from '../lib/settings.js';
import { buildRescueReport } from '../lib/rescue.js';
import { isInteractiveTerminal } from '../lib/ui/terminal.js';
import { TuiApp } from '../lib/ui/app.js';
import crypto from 'node:crypto';

export function createUiServices() {
    return {
        listProjects: () => listProjects(),
        loadProjectReport: (projectPath) => buildRescueReport(projectPath),
        rescue: (projectPath) => buildRescueReport(projectPath),
        openEditor: (projectPath) => {
            const child = pounceAction(projectPath);
            if (!child) throw new Error('Unable to open the configured editor.');
            return child;
        },
        readSettings,
        saveNote: (project, text) => updateProject(project.id, {
            notes: [...project.notes, { id: crypto.randomUUID(), createdAt: new Date().toISOString(), text, next: null }],
        }),
    };
}

export async function uiAction({
    services = createUiServices(),
    interactive = isInteractiveTerminal(),
    renderApp = render,
    output = console,
} = {}) {
    if (!interactive || process.env.CATNIP_PLAIN === '1') {
        output.log('Catnip UI requires an interactive terminal. Use `catnip den`, `catnip rescue`, or `catnip --help`.');
        return 'noninteractive';
    }

    const settings = await services.readSettings();
    if (!settings) throw new Error('Catnip settings are invalid. Fix the settings before launching the UI.');
    const instance = renderApp(React.createElement(TuiApp, {
        services,
        options: { color: settings.color },
    }));
    await instance.waitUntilExit();
    return 'complete';
}
