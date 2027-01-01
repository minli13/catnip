import React from 'react';
import { render } from 'ink';

import { pounceAction } from './pounce.js';
import { appendVisit, readHistory } from '../lib/history.js';
import { addNote, editNote, removeConfirmedNote } from '../lib/notes.js';
import { changeLifecycle, listProjects, removeConfirmedProject } from '../lib/registry.js';
import { readSettings } from '../lib/settings.js';
import { buildRescueReport } from '../lib/rescue.js';
import { hideTask } from '../lib/todos.js';
import { restoreTask } from '../lib/task-visibility.js';
import { completeTask, reopenTask } from '../lib/task-completion.js';
import { isInteractiveTerminal } from '../lib/ui/terminal.js';
import { TuiApp } from '../lib/ui/app.js';

export function createUiServices() {
    return {
        listProjects: () => listProjects(),
        changeLifecycle,
        removeConfirmedProject,
        loadProjectReport: buildRescueReport,
        rescue: (project, options) => buildRescueReport(project, { ...options, history: true }),
        readHistory,
        appendVisit,
        hideTask,
        restoreTask,
        completeTask,
        reopenTask,
        openEditor: (projectPath) => {
            const child = pounceAction(projectPath);
            if (!child) throw new Error('Unable to open the configured editor.');
            return child;
        },
        readSettings,
        saveNote: (project, text, next = null, registryPath) => addNote(project, { text, next }, { registryPath }),
        editNote,
        removeNote: removeConfirmedNote,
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
