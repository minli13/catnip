import assert from 'node:assert/strict';
import test from 'node:test';
import metadata from '../package.json' with { type: 'json' };

import { createProgram } from '../lib/cli.js';
import { huntAction, validateGroupBy } from '../commands/hunt.js';
import { rescueAction, validateExportFormat } from '../commands/rescue.js';
import { createTheme } from '../lib/ui/theme.js';
import { DEFAULT_SETTINGS } from '../lib/settings.js';

test('CLI version follows package metadata', () => {
    assert.equal(createProgram().version(), metadata.version);
});

test('CLI program registers the Phase 1 commands and help text', () => {
    const program = createProgram();
    const commandNames = program.commands.map((command) => command.name()).sort();

    assert.deepEqual(commandNames, ['adopt', 'config', 'den', 'filters', 'github', 'history', 'hunt', 'pounce', 'rescue', 'scratch', 'stats', 'stray', 'tasks', 'ui']);
    assert.match(program.helpInformation(), /stray/);
    assert.match(program.helpInformation(), /hunt/);
    assert.match(program.helpInformation(), /rescue/);
});

test('Stray CLI registration exposes ranking, threshold, and reset options', () => {
    const program = createProgram();
    const stray = program.commands.find((command) => command.name() === 'stray');
    const flags = stray.options.map((option) => option.long).sort();

    assert.deepEqual(flags, ['--days', '--rank', '--reset', '--unrank']);
});

test('CLI exposes Phase 2 color and plain-mode flags', () => {
    const program = createProgram();
    const flags = program.options.map((option) => option.long).sort();

    assert.deepEqual(flags, ['--no-color', '--plain', '--version']);
});

test('CLI cancellation sets the documented exit status', async () => {
    const previousExitCode = process.exitCode;
    process.exitCode = undefined;

    try {
        const program = createProgram({
            interactive: () => true,
            settingsReader: () => DEFAULT_SETTINGS,
            welcomeMenu: async () => 'cancelled',
        });
        await program.parseAsync(['node', 'catnip']);
        assert.equal(process.exitCode, 130);
    } finally {
        process.exitCode = previousExitCode;
    }
});

test('CLI applies saved display preferences before rendering the welcome menu', async () => {
    const envKeys = ['CATNIP_COLOR', 'CATNIP_ANIMATION', 'CATNIP_PLAIN', 'NO_COLOR', 'FORCE_COLOR'];
    const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
    try {
        for (const key of envKeys) delete process.env[key];
        process.env.FORCE_COLOR = '1';
        let display;
        const program = createProgram({
            interactive: () => true,
            settingsReader: () => ({ ...DEFAULT_SETTINGS, color: 'never', animation: 'never' }),
            welcomeMenu: async ({ options }) => {
                display = {
                    color: createTheme({ ...options, isTTY: true }).color,
                    animation: process.env.CATNIP_ANIMATION,
                    noColor: process.env.NO_COLOR,
                    forceColor: process.env.FORCE_COLOR,
                };
                return 'hunt';
            },
        });

        await program.parseAsync(['node', 'catnip']);
        assert.deepEqual(display, { color: false, animation: 'never', noColor: '1', forceColor: undefined });
    } finally {
        for (const key of envKeys) {
            if (previous[key] === undefined) delete process.env[key];
            else process.env[key] = previous[key];
        }
    }
});

test('CLI --no-color overrides a saved always-color preference', async () => {
    const envKeys = ['CATNIP_COLOR', 'CATNIP_ANIMATION', 'CATNIP_PLAIN', 'NO_COLOR', 'FORCE_COLOR'];
    const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
    try {
        for (const key of envKeys) delete process.env[key];
        process.env.FORCE_COLOR = '1';
        let color;
        let forceColor;
        const program = createProgram({
            interactive: () => true,
            settingsReader: () => ({ ...DEFAULT_SETTINGS, color: 'always' }),
            welcomeMenu: async ({ options }) => {
                color = createTheme({ ...options, isTTY: true }).color;
                forceColor = process.env.FORCE_COLOR;
                return 'hunt';
            },
        });

        await program.parseAsync(['node', 'catnip', '--no-color']);
        assert.equal(color, false);
        assert.equal(forceColor, undefined);
    } finally {
        for (const key of envKeys) {
            if (previous[key] === undefined) delete process.env[key];
            else process.env[key] = previous[key];
        }
    }
});

test('CLI applies a saved always-color preference to the welcome menu', async () => {
    const envKeys = ['CATNIP_COLOR', 'CATNIP_ANIMATION', 'CATNIP_PLAIN', 'NO_COLOR', 'FORCE_COLOR'];
    const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
    try {
        for (const key of envKeys) delete process.env[key];
        process.env.FORCE_COLOR = '1';
        let display;
        const program = createProgram({
            interactive: () => true,
            settingsReader: () => ({ ...DEFAULT_SETTINGS, color: 'always' }),
            welcomeMenu: async ({ options }) => {
                display = {
                    color: createTheme({ ...options, isTTY: false }).color,
                    forceColor: process.env.FORCE_COLOR,
                };
                return 'hunt';
            },
        });

        await program.parseAsync(['node', 'catnip']);
        assert.deepEqual(display, { color: true, forceColor: '1' });
    } finally {
        for (const key of envKeys) {
            if (previous[key] === undefined) delete process.env[key];
            else process.env[key] = previous[key];
        }
    }
});

test('CLI --plain disables saved styling and animation', async () => {
    const envKeys = ['CATNIP_COLOR', 'CATNIP_ANIMATION', 'CATNIP_PLAIN', 'NO_COLOR', 'FORCE_COLOR'];
    const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
    try {
        for (const key of envKeys) delete process.env[key];
        let display;
        const program = createProgram({
            interactive: () => true,
            settingsReader: () => assert.fail('Plain mode should not read display settings.'),
            welcomeMenu: async ({ options }) => {
                display = {
                    plain: options.plain,
                    color: createTheme({ ...options, isTTY: true }).color,
                    animation: process.env.CATNIP_ANIMATION,
                    noColor: process.env.NO_COLOR,
                    forceColor: process.env.FORCE_COLOR,
                };
                return 'noninteractive';
            },
        });

        await program.parseAsync(['node', 'catnip', '--plain']);
        assert.deepEqual(display, { plain: true, color: false, animation: 'never', noColor: '1', forceColor: undefined });
    } finally {
        for (const key of envKeys) {
            if (previous[key] === undefined) delete process.env[key];
            else process.env[key] = previous[key];
        }
    }
});

test('hunt and rescue expose Phase 3 options and optional project paths', () => {
    const program = createProgram();
    const hunt = program.commands.find((command) => command.name() === 'hunt');
    const rescue = program.commands.find((command) => command.name() === 'rescue');

    assert.deepEqual(hunt.options.map((option) => option.long).sort(), [
        '--all-tasks', '--assignee', '--exclude', '--filter-marker', '--group-by', '--include', '--marker', '--search', '--show-completed', '--show-hidden', '--show-ids',
    ]);
    assert.deepEqual(rescue.options.map((option) => option.long).sort(), ['--all-tasks', '--assignee', '--exclude', '--export', '--include', '--json', '--output', '--search']);
    assert.equal(rescue.registeredArguments[0].required, false);
});

test('F17.1 both actions explain invalid path filters and return usage errors', async (t) => {
    const prior = process.exitCode;
    t.after(() => { process.exitCode = prior; });
    const errors = t.mock.method(console, 'error', () => {});
    for (const action of [huntAction, rescueAction]) {
        process.exitCode = 0;
        await action('tests/fixtures/hunt-project', { include: ['../outside'] });
        assert.equal(process.exitCode, 2);
        assert.match(errors.mock.calls.at(-1).arguments[0], /Invalid --include/);
    }
});

test('Phase 3 option validators reject unsupported values', () => {
    assert.equal(validateGroupBy('file'), true);
    assert.equal(validateGroupBy('marker'), true);
    assert.equal(validateGroupBy('invalid'), false);
    assert.equal(validateExportFormat('markdown'), true);
    assert.equal(validateExportFormat('json'), false);
});
