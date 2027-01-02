import { Command } from 'commander';
import metadata from '../package.json' with { type: 'json' };

import { strayAction } from '../commands/stray.js';
import { huntAction } from '../commands/hunt.js';
import { filtersAction } from '../commands/filters.js';
import { tasksAction } from '../commands/tasks.js';
import { rescueAction } from '../commands/rescue.js';
import { historyAction } from '../commands/history.js';
import { githubAction, githubDisclosure } from '../commands/github.js';
import { adoptAction } from '../commands/adopt.js';
import { denAction, denEditAction, denForgetAction } from '../commands/den.js';
import { scratchAction } from '../commands/scratch.js';
import { pounceAction } from '../commands/pounce.js';
import { statsAction } from '../commands/stats.js';
import { configAction } from '../commands/config.js';
import { uiAction } from '../commands/ui.js';
import { sanitizeText } from './output.js';
import { readConfig } from './config.js';
import { listProjects } from './registry.js';
import { readSettings } from './settings.js';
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

export function createProgram({
    welcomeMenu = runWelcomeMenu,
    interactive = isInteractiveTerminal,
    settingsReader = readSettings,
    github = {},
} = {}) {
    const program = new Command();

    program
        .name('catnip')
        .description('CLI for catnip things')
        .version(metadata.version)
        .option('--no-color', 'Disable terminal colors')
        .option('--plain', 'Disable terminal styling and animation');

    program.hook('preAction', (_thisCommand, actionCommand) => {
        const options = actionCommand.optsWithGlobals();
        if (actionCommand.name() === 'github' && options.json) return;
        if (options.plain) {
            process.env.CATNIP_PLAIN = '1';
            process.env.CATNIP_COLOR = 'never';
            process.env.CATNIP_ANIMATION = 'never';
            process.env.NO_COLOR = '1';
            delete process.env.FORCE_COLOR;
            return;
        }

        let settings;
        try {
            settings = settingsReader();
        } catch (error) {
            if (actionCommand.name() !== 'github') throw error;
            // Invalid display preferences must not bypass GitHub's consent checks.
            settings = false;
        }
        if (settings === false) {
            console.error('Warning: Catnip settings are invalid and were preserved; automatic display preferences are being used.');
            process.env.CATNIP_COLOR = 'auto';
            process.env.CATNIP_ANIMATION = 'auto';
        } else {
            process.env.CATNIP_COLOR = settings.color;
            process.env.CATNIP_ANIMATION = settings.animation;
        }
        if (options.color === false || settings?.color === 'never') {
            process.env.NO_COLOR = '1';
            delete process.env.FORCE_COLOR;
        } else if (process.env.NO_COLOR !== undefined) {
            delete process.env.FORCE_COLOR;
        } else if (settings?.color === 'always') {
            process.env.FORCE_COLOR = '1';
        }
    });

    program.action(async () => {
        const menuOptions = { ...program.opts() };
        delete menuOptions.color;
        const result = await welcomeMenu({
            interactive: interactive(),
            options: menuOptions,
            getSavedRoot: () => readConfig()?.projectsRoot,
            getProjects: listProjects,
            actions: {
                stray: (directory, options) => strayAction(directory, { ...options, returnProjects: true }),
                hunt: huntAction,
                rescue: (project, options) => rescueAction(project, { ...options, action: 'welcome-rescue' }),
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
        .option('--show-ids', 'Show task IDs for an adopted project')
        .option('--show-hidden', 'Also list matching hidden tasks')
        .option('--show-completed', 'Also list matching completed tasks')
        .option('--assignee <handle>', 'Match a local task assignee, ignoring case', collectOption)
        .option('--search <text>', 'Find literal text in task descriptions, ignoring case', collectOption)
        .option('--all-tasks', 'Ignore saved task paths for this scan')
        .option('--include <glob>', 'Include matching task paths (repeatable)', collectOption)
        .option('--exclude <glob>', 'Exclude matching task paths (repeatable)', collectOption)
        .option('--marker <marker>', 'Add a marker to the default marker set', collectOption, [])
        .option('--filter-marker <marker>', 'Only show matching markers', collectOption, [])
        .option('--group-by <groupBy>', 'Group results by file or marker')
        .action(huntAction);

    program
        .command('rescue')
        .description('Suggest a next step and record eligible visits to adopted projects')
        .argument('[project]', 'Project directory to summarize')
        .option('--assignee <handle>', 'Match a local task assignee, ignoring case', collectOption)
        .option('--search <text>', 'Find literal text in task descriptions, ignoring case', collectOption)
        .option('--all-tasks', 'Ignore saved task paths for this scan')
        .option('--include <glob>', 'Include matching task paths (repeatable)', collectOption)
        .option('--exclude <glob>', 'Exclude matching task paths (repeatable)', collectOption)
        .option('--json', 'Emit a structured JSON report')
        .option('--export <format>', 'Export a report format, currently markdown')
        .option('--output <path>', 'Write an export to a new path')
        .action(rescueAction);

    program
        .command('history <project>')
        .description('Show local visits for an adopted project by ID or unique name')
        .option('--clear', 'Clear recorded visits for this project after confirmation')
        .option('--yes', 'Confirm --clear without prompting')
        .action((project, options) => historyAction(project, options));

    const githubCommand = program.command('github <owner/repository>')
        .description('List open issues and pull requests for a public GitHub repository')
        .option('--yes', 'Authorize this invocation without prompting (required outside a terminal)')
        .option('--json', 'Print JSON instead of terminal output (requires --yes)')
        .addHelpText('after', '\n' + githubDisclosure)
        .action((repository, options) => githubAction(repository, options, { interactive, ...github }));
    githubCommand.error = (message, options) =>
        Command.prototype.error.call(githubCommand, sanitizeText(message), { ...options, exitCode: 2 });

    const tasks = program.command('tasks').description('Manage task visibility and completion in an adopted project');
    tasks.command('hide <project> <task-id>')
        .option('--marker <marker>', 'Include a custom Hunt marker', collectOption)
        .action((project, id, options) => tasksAction('hide', project, id, options));
    tasks.command('hidden <project>')
        .option('--marker <marker>', 'Include a custom Hunt marker', collectOption)
        .action((project, options) => tasksAction('hidden', project, null, options));
    tasks.command('restore <project> <task-id>')
        .action((project, id, options) => tasksAction('restore', project, id, options));
    tasks.command('complete <project> <task-id>')
        .description('Complete a unique open task locally using its full Hunt ID')
        .option('--marker <marker>', 'Include a custom Hunt marker', collectOption)
        .action((project, id, options) => tasksAction('complete', project, id, options));
    tasks.command('completed <project>')
        .description('List all completions and their current matches')
        .option('--marker <marker>', 'Include a custom Hunt marker', collectOption)
        .action((project, options) => tasksAction('completed', project, null, options));
    tasks.command('reopen <project> <task-id>')
        .description('Remove a completion by full ID, even without a source match')
        .action((project, id, options) => tasksAction('reopen', project, id, options));

    const filters = program.command('filters').description('Manage saved task paths for an adopted project');
    filters.command('list <id>').action((id, options) => filtersAction('list', id, options));
    for (const action of ['add', 'remove']) {
        filters.command(`${action} <id>`)
            .option('--include <glob>', 'Include rule (repeatable)', collectOption)
            .option('--exclude <glob>', 'Exclude rule (repeatable)', collectOption)
            .action((id, options) => filtersAction(action, id, options));
    }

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
        .option('--tag <tag>', 'Filter by tag', collectOption)
        .option('--favorite', 'Show favorites')
        .option('--priority <priority>', 'Filter by priority')
        .option('--json', 'Emit JSON')
        .action(options => denAction({ ...options, tag: options.tag?.at(-1) }));
    den.command('edit <id>')
        .option('--name <name>')
        .option('--lifecycle <lifecycle>')
        .option('--priority <priority>')
        .option('--tag <tag>', 'Replace tags', collectOption)
        .option('--favorite')
        .option('--unfavorite')
        // Commander parses shared edit flags on den before dispatching the subcommand.
        .action((id, options) => denEditAction(id, { ...den.opts(), ...options }));
    den.command('forget <id>')
        .option('--yes', 'Skip confirmation')
        .action((id, options) => denForgetAction(id, options));

    program
        .command('scratch <id>')
        .description('Save, list, edit or remove project notes')
        .option('--note <text>')
        .option('--next <text>')
        .option('--list')
        .option('--show-ids', 'Include full note IDs with --list')
        .option('--edit <note-id>', 'Update a note by ID', collectOption)
        .option('--clear-next', 'Clear the next action with --edit')
        .option('--remove <note-id>', 'Permanently remove a note by ID', collectOption)
        .option('--yes', 'Confirm --remove without prompting')
        .action((id, options) => {
            if (options.edit?.length > 1 || options.remove?.length > 1) {
                console.error('Specify --edit or --remove only once.');
                process.exitCode = 2;
                return;
            }
            return scratchAction(id, { ...options, edit: options.edit?.[0], remove: options.remove?.[0] });
        });

    program
        .command('pounce <id>')
        .description('Open a project in the configured editor')
        .action(pounceAction);

    program
        .command('stats')
        .description('Show registry statistics')
        .option('--json')
        .option('--refresh')
        .action(async (options) => {
            try {
                return await statsAction(options);
            } catch (error) {
                console.error(sanitizeText(error.message));
                process.exitCode = 1;
            }
        });

    const config = program.command('config').description('Manage Catnip settings').option('--json').action(configAction);
    config.command('get <key>').action((key) => configAction({ action: 'get', key }));
    config.command('set <key> <value>').action((key, value) => configAction({ action: 'set', key, value }));
    config.command('reset <key>').action((key) => configAction({ action: 'reset', key }));

    program.command('ui').description('Launch the Ink dashboard').action(() => uiAction());

    return program;
}
