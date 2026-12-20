import { Command } from 'commander';

import { strayAction } from '../commands/stray.js';
import { huntAction } from '../commands/hunt.js';
import { rescueAction } from '../commands/rescue.js';
import { adoptAction } from '../commands/adopt.js';
import { denAction, denEditAction, denForgetAction } from '../commands/den.js';
import { scratchAction } from '../commands/scratch.js';
import { pounceAction } from '../commands/pounce.js';
import { statsAction } from '../commands/stats.js';
import { configAction } from '../commands/config.js';
import { uiAction } from '../commands/ui.js';
import { sanitizeText } from './output.js';
import { runWelcomeMenu } from './ui/menu.js';
import { isInteractiveTerminal } from './ui/terminal.js';

function collectOption(value, previous = []) {
    return [...previous, value];
}

export function reportFatalError(label, error, logger = console.error) {
    const detail = error?.stack || error;
    logger(`${sanitizeText(label)}: ${sanitizeText(detail)}`);
    return 1;
}

export function createProgram({ welcomeMenu = runWelcomeMenu, interactive = isInteractiveTerminal } = {}) {
    const program = new Command();

    program
        .name('catnip')
        .description('CLI for catnip things')
        .version('1.0.0')
        .option('--no-color', 'Disable terminal colors')
        .option('--plain', 'Disable prompts, animation, and terminal styling');

    program.hook('preAction', (_thisCommand, actionCommand) => {
        const options = actionCommand.optsWithGlobals();
        if (options.plain) process.env.CATNIP_PLAIN = '1';
        if (options.color === false || options.plain) process.env.NO_COLOR = '1';
    });

    program.action(async () => {
        const result = await welcomeMenu({
        interactive: interactive(),
        options: program.opts(),
        actions: {
            stray: () => strayAction(),
            hunt: () => huntAction(),
            rescue: (project) => rescueAction(project),
        },
        });
        if (result === 'cancelled') process.exitCode = 130;
        return result;
    });

    program
        .command('stray')
        .description('Find abandoned projects')
        .argument('[directory]', 'Directory to scan')
        .option('--rank', 'Sort by most neglected')
        .option('--unrank', 'Sort by least neglected')
        .option('--days <days>', 'Show projects inactive for at least this many days')
        .option('--reset', 'Reset projects root directory')
        .action(strayAction);

    program
        .command('hunt')
        .description('Hunt for TODOs and issues')
        .argument('[directory]', 'Project directory to scan')
        .option('--marker <marker>', 'Add a marker to the default marker set', collectOption, [])
        .option('--filter-marker <marker>', 'Only show matching markers', collectOption, [])
        .option('--group-by <groupBy>', 'Group results by file or marker')
        .action(huntAction);

    program
        .command('rescue')
        .description('Summarize a project and suggest a next step')
        .argument('[project]', 'Project directory to summarize')
        .option('--json', 'Emit a structured JSON report')
        .option('--export <format>', 'Export a report format, currently markdown')
        .option('--output <path>', 'Write an export to a new path')
        .action(rescueAction);

    program
        .command('adopt')
        .description('Register a project')
        .argument('<path>', 'Project directory to register')
        .option('--name <name>', 'Display name')
        .action(adoptAction);

    const den = program
        .command('den')
        .description('List adopted projects')
        .option('--status <status>', 'Filter by lifecycle')
        .option('--tag <tag>', 'Filter by tag')
        .option('--favorite', 'Show favorites')
        .option('--priority <priority>', 'Filter by priority')
        .option('--json', 'Emit JSON')
        .action(denAction);
    den.command('edit <id>')
        .option('--name <name>')
        .option('--lifecycle <lifecycle>')
        .option('--priority <priority>')
        .option('--tag <tag>', 'Replace tags', collectOption, [])
        .option('--favorite')
        .option('--unfavorite')
        .action(denEditAction);
    den.command('forget <id>')
        .option('--yes', 'Skip confirmation')
        .action(denForgetAction);

    program
        .command('scratch <id>')
        .description('Save or list project notes')
        .option('--note <text>')
        .option('--next <text>')
        .option('--list')
        .action(scratchAction);

    program
        .command('pounce <id>')
        .description('Open a project in the configured editor')
        .action(pounceAction);

    program
        .command('stats')
        .description('Show registry statistics')
        .option('--json')
        .option('--refresh')
        .action(statsAction);

    const config = program.command('config').description('Manage Catnip settings').option('--json').action(configAction);
    config.command('get <key>').action((key) => configAction({ action: 'get', key }));
    config.command('set <key> <value>').action((key, value) => configAction({ action: 'set', key, value }));
    config.command('reset <key>').action((key) => configAction({ action: 'reset', key }));

    program.command('ui').description('Launch the Ink dashboard').action(uiAction);

    return program;
}
