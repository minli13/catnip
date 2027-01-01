import { intro, isCancel, select, text, outro } from '@clack/prompts';
import { setImmediate } from 'node:timers/promises';

import { renderBanner } from './banner.js';
import { chooseDirectory } from './directory.js';
import { sanitizeText } from '../output.js';
import { mascot } from './mascots.js';
import { createTheme } from './theme.js';
import { isInteractiveTerminal, terminalWidth, wrapText } from './terminal.js';

const GOODBYE_MESSAGE = `${mascot('idle')} See you next time.`;

async function nextAction({ action, directory, projects, prompts, isCancelled, width }) {
    const options = [];
    if (action === 'stray') {
        if (projects.length) {
            options.push({ value: 'rescue', label: 'Rescue a project' }, { value: 'hunt', label: 'Hunt for tasks' });
        }
        options.push({ value: 'another', label: 'Scan another directory' });
    } else if (action === 'hunt') {
        options.push({ value: 'rescue', label: 'Rescue this project' }, { value: 'another', label: 'Hunt another project' });
    } else {
        options.push({ value: 'hunt', label: 'Hunt for unfinished tasks' }, { value: 'another', label: 'Rescue another project' });
    }
    options.push({ value: 'menu', label: 'Main menu' }, { value: 'exit', label: 'Exit' });

    while (true) {
        const choice = await prompts.select({ message: wrapText('What would you like to do next?', width), options });
        if (isCancelled(choice) || choice === 'menu') return;
        if (choice === 'exit') return { choice };
        if (choice === 'another') return { choice: action };
        if (action !== 'stray') return { choice, directory };

        const selected = await prompts.select({
            message: wrapText(choice === 'hunt' ? 'Choose a project to hunt' : 'Choose a project to rescue', width),
            options: [
                ...projects.map((project, index) => ({ value: index, label: sanitizeText(project.name).replaceAll('\n', ' ') })),
                { value: 'back', label: 'Back' },
            ],
        });
        if (isCancelled(selected)) return;
        if (selected !== 'back') return { choice, directory: projects[selected].directory };
    }
}

export async function runWelcomeMenu({
    interactive = isInteractiveTerminal(),
    options = {},
    prompts = { select, text, intro, outro },
    actions = {},
    getSavedRoot = () => undefined,
    getProjects = () => [],
    input = process.stdin,
    output = console,
    isCancelled = isCancel,
} = {}) {
    const theme = createTheme(options);
    if (!interactive) {
        output.log(theme.metadata('Run `catnip --help` to see available commands.'));
        return 'noninteractive';
    }

    const width = options.width || terminalWidth();
    prompts.intro(renderBanner(theme, width));

    // Clack returns the same cancellation symbol for Escape and Ctrl+C.
    let interrupted = false;
    function onKeypress(_, key) {
        if (key?.ctrl && key.name === 'c') interrupted = true;
    }

    let result = 'cancelled';
    let next;
    const lastPaths = {};
    input.on('keypress', onKeypress);
    try {
        while (!interrupted) {
            const choice = next?.choice ?? await prompts.select({
                message: wrapText('What should Catnip help with?', width),
                options: [
                    { value: 'stray', label: 'Find strays' },
                    { value: 'hunt', label: 'Hunt tasks' },
                    { value: 'rescue', label: 'Rescue a project' },
                    { value: 'exit', label: 'Exit' },
                ],
            });

            if (isCancelled(choice)) break;
            if (choice === 'exit') {
                result = 'exit';
                break;
            }

            const selection = await chooseDirectory({
                choice, prompts, isCancelled, width, getProjects,
                savedRoot: choice === 'stray' ? getSavedRoot() : undefined,
                reuseDirectory: next?.directory,
                initialValue: lastPaths[choice],
                interrupted: () => interrupted,
            });
            next = undefined;
            if (!selection) continue;
            if (selection.exit) {
                result = 'exit';
                break;
            }
            const action = selection.action ?? choice;
            lastPaths[action] = selection.directory;

            // A recoverable command error belongs to this attempt, not the session.
            const previousExitCode = process.exitCode;
            let projects;
            if (action === 'stray') {
                projects = await actions.stray(selection.directory, {
                    promptToSave: selection.promptToSave,
                    scanConfirmed: selection.scanConfirmed,
                });
            } else if (action === 'rescue') {
                await actions.rescue(selection.directory, { interrupted: () => interrupted });
            } else await actions[action](selection.directory);
            if (process.exitCode === 2) {
                process.exitCode = previousExitCode;
                continue;
            }
            if (interrupted || (action === 'stray' && !projects)) continue;
            next = await nextAction({ action, directory: selection.directory, projects, prompts, isCancelled, width });
            // Let Clack finish closing the result prompt before reopening stdin on Windows.
            if (!next) await setImmediate();
        }
        prompts.outro(GOODBYE_MESSAGE);
        return result;
    } finally {
        input.off('keypress', onKeypress);
    }
}
