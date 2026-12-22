import { intro, isCancel, select, text, outro } from '@clack/prompts';

import { renderBanner } from './banner.js';
import { mascot } from './mascots.js';
import { createTheme } from './theme.js';
import { isInteractiveTerminal, terminalWidth, wrapText } from './terminal.js';

const GOODBYE_MESSAGE = `${mascot('idle')} See you next time.`;

export async function runWelcomeMenu({
    interactive = isInteractiveTerminal(),
    options = {},
    prompts = { select, text, intro, outro },
    actions = {},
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
    const choice = await prompts.select({
        message: wrapText('What should Catnip help with?', width),
        options: [
            { value: 'stray', label: 'Find strays' },
            { value: 'hunt', label: 'Hunt tasks' },
            { value: 'rescue', label: 'Rescue a project' },
        ],
    });

    if (isCancelled(choice)) {
        prompts.outro(GOODBYE_MESSAGE);
        return 'cancelled';
    }

    if (choice === 'stray') await actions.stray?.();
    if (choice === 'hunt') await actions.hunt?.();
    if (choice === 'rescue') {
        const project = await prompts.text({ message: 'Project directory: ' });
        if (!isCancelled(project)) {
            if (!project?.trim()) {
                prompts.outro(`${mascot('confused')} Enter a project directory.`);
                process.exitCode = 2;
                return choice;
            }
            await actions.rescue?.(project);
        }
    }

    if (!process.exitCode) prompts.outro(GOODBYE_MESSAGE);
    return choice;
}
