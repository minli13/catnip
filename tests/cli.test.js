import assert from 'node:assert/strict';
import test from 'node:test';

import { createProgram } from '../lib/cli.js';
import { validateGroupBy } from '../commands/hunt.js';
import { validateExportFormat } from '../commands/rescue.js';

test('CLI program registers the Phase 1 commands and help text', () => {
    const program = createProgram();
    const commandNames = program.commands.map((command) => command.name()).sort();

    assert.deepEqual(commandNames, ['adopt', 'config', 'den', 'hunt', 'pounce', 'rescue', 'scratch', 'stats', 'stray', 'ui']);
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
            welcomeMenu: async () => 'cancelled',
        });
        await program.parseAsync(['node', 'catnip']);
        assert.equal(process.exitCode, 130);
    } finally {
        process.exitCode = previousExitCode;
    }
});

test('hunt and rescue expose Phase 3 options and optional project paths', () => {
    const program = createProgram();
    const hunt = program.commands.find((command) => command.name() === 'hunt');
    const rescue = program.commands.find((command) => command.name() === 'rescue');

    assert.deepEqual(hunt.options.map((option) => option.long).sort(), [
        '--filter-marker', '--group-by', '--marker',
    ]);
    assert.deepEqual(rescue.options.map((option) => option.long).sort(), ['--export', '--json', '--output']);
    assert.equal(rescue.registeredArguments[0].required, false);
});

test('Phase 3 option validators reject unsupported values', () => {
    assert.equal(validateGroupBy('file'), true);
    assert.equal(validateGroupBy('marker'), true);
    assert.equal(validateGroupBy('invalid'), false);
    assert.equal(validateExportFormat('markdown'), true);
    assert.equal(validateExportFormat('json'), false);
});
