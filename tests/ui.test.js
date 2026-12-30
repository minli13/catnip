import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { EventEmitter } from 'node:events';

import { renderBanner } from '../lib/ui/banner.js';
import { activityMascot, completionMascot, errorMascot, mascot, resultMascot } from '../lib/ui/mascots.js';
import { directoryIssue } from '../lib/ui/directory.js';
import { runWelcomeMenu } from '../lib/ui/menu.js';
import { createProgress } from '../lib/ui/progress.js';
import { createTheme, DESIGN_TOKENS } from '../lib/ui/theme.js';
import { wrapText } from '../lib/ui/terminal.js';
import { uiAction } from '../commands/ui.js';

test('theme supports plain output without terminal styling', () => {
    const theme = createTheme({ plain: true });

    assert.equal(theme.color, false);
    assert.equal(theme.heading('Catnip').includes('\u001b'), false);
    assert.equal(renderBanner(theme).includes('C A T N I P'), true);
});

test('theme honors NO_COLOR and explicit color disablement', () => {
    const previous = process.env.NO_COLOR;
    try {
        process.env.NO_COLOR = '1';
        assert.equal(createTheme().color, false);
        assert.equal(createTheme().heading('Catnip').includes('\u001b'), false);
    } finally {
        if (previous === undefined) delete process.env.NO_COLOR;
        else process.env.NO_COLOR = previous;
    }

    assert.equal(createTheme({ color: false }).color, false);
    assert.equal(createTheme({ color: false }).warning('Warning').includes('\u001b'), false);
});

test('theme honors auto, always, and never color policies', () => {
    const previous = process.env.NO_COLOR;
    const previousPolicy = process.env.CATNIP_COLOR;
    const previousForceColor = process.env.FORCE_COLOR;
    try {
        delete process.env.NO_COLOR;
        delete process.env.CATNIP_COLOR;
        delete process.env.FORCE_COLOR;
        assert.equal(createTheme({ color: 'auto', isTTY: false }).color, false);
        assert.equal(createTheme({ color: 'auto', isTTY: true }).color, true);
        assert.equal(createTheme({ color: 'always', isTTY: false }).color, true);
        assert.equal(createTheme({ color: 'never', isTTY: true }).color, false);
        assert.equal(createTheme({ color: 'always', plain: true, isTTY: true }).color, false);

        process.env.NO_COLOR = '1';
        assert.equal(createTheme({ color: 'always', isTTY: true }).color, false);
        assert.equal(createTheme({ color: 'auto', isTTY: true }).color, false);
        delete process.env.NO_COLOR;
        process.env.CATNIP_COLOR = 'never';
        assert.equal(createTheme({ isTTY: true }).color, false);
        process.env.CATNIP_COLOR = 'always';
        assert.equal(createTheme({ isTTY: false }).color, true);
    } finally {
        if (previous === undefined) delete process.env.NO_COLOR;
        else process.env.NO_COLOR = previous;
        if (previousPolicy === undefined) delete process.env.CATNIP_COLOR;
        else process.env.CATNIP_COLOR = previousPolicy;
        if (previousForceColor === undefined) delete process.env.FORCE_COLOR;
        else process.env.FORCE_COLOR = previousForceColor;
    }
});

test('TUI passes the saved color policy to its theme', async () => {
    for (const color of ['auto', 'always', 'never']) {
        let renderedApp;
        const result = await uiAction({
            interactive: true,
            services: { readSettings: () => ({ color }) },
            renderApp: (app) => {
                renderedApp = app;
                return { waitUntilExit: async () => {} };
            },
        });

        assert.equal(result, 'complete');
        assert.equal(renderedApp.props.options.color, color);
    }
});

test('TUI reports invalid saved settings instead of choosing a color fallback', async () => {
    await assert.rejects(
        uiAction({
            interactive: true,
            services: { readSettings: () => false },
            renderApp: () => {
                throw new Error('The TUI should not render with invalid settings.');
            },
        }),
        /Catnip settings are invalid/,
    );
});

test('plain mode does not enter the Ink TUI', async () => {
    const previousPlain = process.env.CATNIP_PLAIN;
    process.env.CATNIP_PLAIN = '1';
    const messages = [];
    try {
        const result = await uiAction({
            interactive: true,
            services: { readSettings: () => assert.fail('Plain mode should not load TUI settings.') },
            renderApp: () => assert.fail('Plain mode must not enter Ink raw mode.'),
            output: { log: (message) => messages.push(message) },
        });

        assert.equal(result, 'noninteractive');
        assert.deepEqual(messages, [
            'Catnip UI requires an interactive terminal. Use `catnip den`, `catnip rescue`, or `catnip --help`.',
        ]);
    } finally {
        if (previousPlain === undefined) delete process.env.CATNIP_PLAIN;
        else process.env.CATNIP_PLAIN = previousPlain;
    }
});

test('mascots expose the design-system states', () => {
    assert.equal(mascot('idle'), '( o.o )');
    assert.equal(mascot('sleeping'), '( -.- ) zZ');
    assert.equal(mascot('excited'), '( ^o^ )');
    assert.equal(mascot('missing'), '( o.o )');
});

test('runtime mascot selectors cover design-system result states', () => {
    assert.equal(activityMascot('sleeping'), mascot('sleeping'));
    assert.equal(resultMascot(1), mascot('happy'));
    assert.equal(resultMascot(0), mascot('curious'));
    assert.equal(resultMascot(0, 'task-list'), mascot('happy'));
    assert.equal(completionMascot(), mascot('excited'));
    assert.equal(errorMascot(), mascot('sad'));
});

test('theme exposes shared design tokens and disables Ink colors in plain mode', () => {
    const previousNoColor = process.env.NO_COLOR;
    const previousPlain = process.env.CATNIP_PLAIN;
    const previousForceColor = process.env.FORCE_COLOR;
    try {
        delete process.env.NO_COLOR;
        delete process.env.CATNIP_PLAIN;
        delete process.env.FORCE_COLOR;
        const theme = createTheme({ isTTY: true });
        assert.equal(theme.colors.heading, DESIGN_TOKENS.lavender);
        assert.equal(theme.colors.metadata, DESIGN_TOKENS.lavender);
        assert.equal(theme.colors.success, DESIGN_TOKENS.catnip);
        assert.equal(theme.colors.warning, DESIGN_TOKENS.amber);
        assert.equal(theme.colors.error, DESIGN_TOKENS.rose);
        assert.equal(createTheme({ plain: true }).colors.success, undefined);
        assert.equal(createTheme({ plain: true }).colors.metadata, undefined);
        const redirected = createTheme({ isTTY: false });
        assert.equal(redirected.color, false);
        assert.equal(redirected.heading('Heading').includes('\u001b'), false);
    } finally {
        if (previousNoColor === undefined) delete process.env.NO_COLOR;
        else process.env.NO_COLOR = previousNoColor;
        if (previousPlain === undefined) delete process.env.CATNIP_PLAIN;
        else process.env.CATNIP_PLAIN = previousPlain;
        if (previousForceColor === undefined) delete process.env.FORCE_COLOR;
        else process.env.FORCE_COLOR = previousForceColor;
    }
});

test('theme accents meet readable contrast on light and dark backgrounds', () => {
    function luminance(hex) {
        const channels = hex.match(/[a-f\d]{2}/gi).map((channel) => parseInt(channel, 16) / 255);
        const linear = channels.map((channel) =>
            channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
        return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
    }

    for (const token of ['catnip', 'lavender', 'amber', 'rose']) {
        const value = luminance(DESIGN_TOKENS[token]);
        const lightRatio = 1.05 / (value + 0.05);
        const darkRatio = (value + 0.05) / 0.05;
        assert.ok(lightRatio >= 4.5, `${token} light-background contrast ${lightRatio.toFixed(2)} is below 4.5:1`);
        assert.ok(darkRatio >= 4.5, `${token} dark-background contrast ${darkRatio.toFixed(2)} is below 4.5:1`);
    }
});

test('welcome banner keeps cat ASCII in terminal-default foreground', () => {
    const previousNoColor = process.env.NO_COLOR;
    const previousForceColor = process.env.FORCE_COLOR;
    try {
        delete process.env.NO_COLOR;
        delete process.env.FORCE_COLOR;
        const banner = renderBanner(createTheme({ color: 'always', isTTY: true }), 80).split('\n');

        assert.ok(banner[0].startsWith(' /\\_/\\'));
        assert.ok(banner[1].startsWith('   ( o.o )'));
        assert.equal(banner[2], '    > ^ <');
        assert.equal(banner[1].includes('\u001b'), false);
        assert.equal(banner[2].includes('\u001b'), false);
    } finally {
        if (previousNoColor === undefined) delete process.env.NO_COLOR;
        else process.env.NO_COLOR = previousNoColor;
        if (previousForceColor === undefined) delete process.env.FORCE_COLOR;
        else process.env.FORCE_COLOR = previousForceColor;
    }
});

test('terminal text wraps to the requested width', () => {
    assert.equal(wrapText('one two three four', 7), 'one two\nthree\nfour');
    assert.equal(wrapText('abcdefghij', 4), 'abcd\nefgh\nij');
});

test('banner and menu text stay within narrow widths', async () => {
    const banner = renderBanner(createTheme({ plain: true }), 16);
    assert.ok(banner.split('\n').every((line) => line.length <= 16));
    const wideBanner = renderBanner(createTheme({ plain: true }), 80).split('\n');
    assert.equal(wideBanner[0].indexOf('C A T N I P'), wideBanner[1].indexOf('Every project'));
    assert.equal(wideBanner[1].startsWith('   '), true);
    assert.equal(wideBanner[2].startsWith('    '), true);

    let selectOptions;
    await runWelcomeMenu({
        interactive: true,
        options: { width: 12 },
        prompts: {
            intro: () => {},
            select: (options) => {
                selectOptions = options;
                return 'exit';
            },
            text: () => '',
            outro: () => {},
        },
        actions: { hunt: () => {} },
        output: { log() {} },
    });
    assert.ok(selectOptions.message.split('\n').every((line) => line.length <= 12));
});

test('plain mode keeps prompts while disabling styling', async () => {
    const calls = [];
    const result = await runWelcomeMenu({
        interactive: true,
        options: { plain: true },
        prompts: {
            intro: (message) => calls.push(['intro', message]),
            select: () => {
                calls.push(['select']);
                return calls.length === 2 ? 'hunt' : calls.length === 3 ? 'current' : 'exit';
            },
            text: () => '',
            outro: () => calls.push(['outro']),
        },
        actions: { hunt: () => calls.push(['hunt']) },
    });

    assert.equal(result, 'exit');
    assert.equal(calls[0][0], 'intro');
    assert.equal(calls[0][1].includes('\u001b'), false);
    assert.deepEqual(calls.slice(1), [['select'], ['select'], ['hunt'], ['select'], ['outro']]);
});

test('non-interactive progress is static and side-effect free', () => {
    const progress = createProgress({ interactive: false });

    assert.doesNotThrow(() => {
        progress.start('working');
        progress.stop('done');
    });
});

test('plain mode keeps interactive progress static', () => {
    const previousPlain = process.env.CATNIP_PLAIN;
    process.env.CATNIP_PLAIN = '1';
    const options = [];
    try {
        const progress = createProgress({
            interactive: true,
            oraFactory: (config) => {
                options.push(config);
                return { start() {}, stop() {} };
            },
            setIntervalImpl: () => assert.fail('Plain mode must not schedule an animation timer.'),
        });

        progress.start('Scanning');
        progress.stop('Done');
        assert.deepEqual(options, [{ spinner: { interval: 1000, frames: ['.'] } }]);
    } finally {
        if (previousPlain === undefined) delete process.env.CATNIP_PLAIN;
        else process.env.CATNIP_PLAIN = previousPlain;
    }
});

test('interactive progress uses the Ora adapter', () => {
    const progress = createProgress({ interactive: true });

    assert.doesNotThrow(() => {
        progress.start('working');
        progress.stop('done');
    });
});

test('interactive progress animates mascot frames and cleans up every lifecycle', () => {
    const events = [];
    const timers = [];
    const cleared = [];
    const progress = createProgress({
        interactive: true,
        oraFactory: () => ({
            set text(value) { events.push(['text', value]); },
            start: () => events.push(['start']),
            stop: (message) => events.push(['stop', message]),
            fail: (message) => events.push(['fail', message]),
        }),
        setIntervalImpl: (callback) => {
            timers.push(callback);
            return timers.length;
        },
        clearIntervalImpl: (timer) => cleared.push(timer),
    });

    progress.start('Scanning');
    assert.match(events[0][1], /\( O\.O \)/);
    assert.equal(events[1][0], 'start');
    timers[0]();
    assert.match(events[2][1], /\( o\.o \)/);
    progress.stop('Done');
    assert.deepEqual(cleared, [1]);

    progress.start('Scanning');
    progress.fail('Failed');
    assert.deepEqual(cleared, [1, 2]);

    progress.start('Scanning');
    progress.cancel();
    assert.deepEqual(cleared, [1, 2, 3]);
    assert.deepEqual(events.at(-1), ['stop', 'Scan cancelled.']);
});

test('animation never uses a static progress frame and schedules no animation timer', () => {
    const options = [];
    const events = [];
    const progress = createProgress({
        interactive: true,
        animation: 'never',
        oraFactory: (config) => {
            options.push(config);
            return {
                set text(value) { events.push(['text', value]); },
                start: () => events.push(['start']),
                stop: (message) => events.push(['stop', message]),
            };
        },
        setIntervalImpl: () => assert.fail('Animation never must not schedule a timer.'),
    });

    progress.start('Scanning');
    progress.stop('Done');
    assert.deepEqual(options, [{ spinner: { interval: 1000, frames: ['.'] } }]);
    assert.deepEqual(events.map(([event]) => event), ['text', 'start', 'stop']);
});

test('animation always animates interactive progress', () => {
    let timerScheduled = false;
    const progress = createProgress({
        interactive: true,
        animation: 'always',
        oraFactory: () => ({ start() {}, stop() {} }),
        setIntervalImpl: () => {
            timerScheduled = true;
            return 1;
        },
        clearIntervalImpl: () => {},
    });

    progress.start('Scanning');
    progress.stop('Done');
    assert.equal(timerScheduled, true);
});

test('welcome menu routes current, saved and typed directories with one banner', async () => {
    const calls = [];
    const choices = ['hunt', 'current', 'menu', 'stray', 'saved', 'menu', 'rescue', 'enter', 'exit'];
    const result = await runWelcomeMenu({
        interactive: true,
        getSavedRoot: () => 'tests/fixtures',
        options: { plain: true, width: 24 },
        prompts: {
            intro: () => calls.push('intro'),
            select: ({ options }) => {
                const choice = choices.shift();
                assert.ok(options.some((option) => option.value === choice));
                if (choice === 'saved') assert.equal(options[0].value, 'saved');
                return choice;
            },
            text: () => 'tests/fixtures/demo-project',
            outro: (message) => calls.push(message),
        },
        actions: {
            hunt: (dir) => calls.push(dir),
            stray: (dir, options) => { calls.push([dir, options.promptToSave]); return []; },
            rescue: (dir) => calls.push(dir),
        },
    });

    assert.equal(result, 'exit');
    assert.deepEqual(calls, ['intro', process.cwd(), [path.resolve('tests/fixtures'), false],
        path.resolve('tests/fixtures/demo-project'), `${mascot('idle')} See you next time.`]);
});

test('directory retry preserves input, validates blanks and scans only the corrected path', async () => {
    const choices = ['rescue', 'enter', 'retry', 'retry', 'rescue', 'enter', 'exit'];
    const paths = ['package.json', 'package.json/missing', 'tests', 'tests'];
    const initial = [];
    const errors = [];
    const scans = [];
    const previousExitCode = process.exitCode;
    try {
        process.exitCode = 0;
        await runWelcomeMenu({
            interactive: true,
            prompts: {
                intro() {},
                select: ({ message, options }) => {
                    const choice = choices.shift();
                    assert.ok(options.some((option) => option.value === choice));
                    if (choice === 'retry') errors.push(message);
                    return choice;
                },
                text: ({ validate, initialValue }) => {
                    assert.match(validate(''), /Enter a project directory/);
                    assert.match(validate('   '), /o_O/);
                    assert.equal(validate('tests'), undefined);
                    initial.push(initialValue);
                    return paths.shift();
                },
                outro() {},
            },
            actions: {
                rescue: (dir) => {
                    assert.equal(process.exitCode, 0);
                    scans.push(dir);
                    if (scans.length === 1) process.exitCode = 2;
                },
            },
        });
        assert.deepEqual(scans, [path.resolve('tests'), path.resolve('tests')]);
        assert.deepEqual(initial, [undefined, 'package.json', 'package.json/missing', path.resolve('tests')]);
        assert.match(errors[0], /o_O.*file/);
        assert.equal(errors.length, 2);
        assert.equal(process.exitCode, 0);
    } finally {
        process.exitCode = previousExitCode;
    }
});

test('missing, denied and linked directories get distinct guidance', () => {
    assert.match(directoryIssue('missing', { lstatSync() { throw { code: 'ENOENT' }; } }), /T\.T.*not found/);
    assert.match(directoryIssue('private', {
        lstatSync: () => ({ isSymbolicLink: () => false, isDirectory: () => true }),
        opendirSync() { throw { code: 'EACCES' }; },
    }), /T\.T.*Permission denied/);
    assert.match(directoryIssue('link', { lstatSync: () => ({ isSymbolicLink: () => true }) }), /o_O.*link/);
});

test('recovery supports choose, back, main menu and exit without dispatching a scan', async () => {
    const choices = ['stray', 'enter', 'choose', 'back', 'hunt', 'enter', 'menu', 'rescue', 'enter', 'exit'];
    const result = await runWelcomeMenu({
        interactive: true,
        getSavedRoot: () => 'package.json',
        prompts: {
            intro() {},
            select: ({ options, message }) => {
                const choice = choices.shift();
                assert.ok(!message.includes('\x1b'));
                assert.ok(!options.some((option) => option.value === 'saved'));
                assert.ok(options.some((option) => option.value === choice));
                return choice;
            },
            text: () => 'tests/\x1b[31mnonexistent\x1b[0m',
            outro() {},
        },
    });
    assert.equal(result, 'exit');
    assert.deepEqual(choices, []);
});

test('welcome menu handles main-menu cancellation without invoking actions', async () => {
    const cancelled = Symbol('cancelled');
    const calls = [];
    const result = await runWelcomeMenu({
        interactive: true,
        prompts: {
            intro: () => calls.push('intro'),
            select: () => cancelled,
            text: () => cancelled,
            outro: (message) => calls.push(['outro', message]),
        },
        actions: { hunt: () => calls.push('hunt'), rescue: () => calls.push('rescue') },
        isCancelled: (value) => value === cancelled,
        output: { log() {} },
    });

    assert.equal(result, 'cancelled');
    assert.deepEqual(calls, ['intro', ['outro', `${mascot('idle')} See you next time.`]]);
});

test('nested Escape returns to the menu and Ctrl+C exits without scanning', async () => {
    const input = new EventEmitter();
    const cancelled = Symbol('cancelled');
    const calls = [];
    const keys = ['escape', 'escape', 'c'];
    const result = await runWelcomeMenu({
        interactive: true,
        input,
        prompts: {
            intro() {},
            select: ({ options }) => {
                assert.ok(keys.length);
                return options.some((option) => option.value === 'enter') ? 'enter' : 'rescue';
            },
            text: () => {
                const name = keys.shift();
                input.emit('keypress', undefined, { name, ctrl: name === 'c' });
                return cancelled;
            },
            outro: (message) => calls.push(message),
        },
        actions: { rescue: () => assert.fail('Unexpected rescue') },
        isCancelled: (value) => value === cancelled,
    });

    assert.equal(result, 'cancelled');
    assert.deepEqual(keys, []);
    assert.equal(input.listenerCount('keypress'), 0);
    assert.deepEqual(calls, [`${mascot('idle')} See you next time.`]);
});

async function runDirectoryFlow(choices, { projects = [], discovered = [], input, inspect = () => {} } = {}) {
    const calls = [];
    const result = await runWelcomeMenu({
        interactive: true,
        getProjects: () => {
            if (projects instanceof Error) throw projects;
            return projects;
        },
        prompts: {
            intro() {},
            outro() {},
            select: (prompt) => {
                const choice = choices.shift();
                inspect(prompt, choice);
                if (choice !== 'cancel') assert.ok(prompt.options.some(({ value }) => value === choice), prompt.message);
                return choice;
            },
            text: (options) => typeof input === 'function' ? input(options) : input,
        },
        isCancelled: (value) => value === 'cancel',
        actions: {
            hunt: (dir) => calls.push(['hunt', dir]),
            rescue: (dir) => calls.push(['rescue', dir]),
            stray: (dir, options) => { calls.push(['stray', dir, options]); return discovered; },
        },
    });
    assert.equal(result, 'exit');
    assert.deepEqual(choices, []);
    return calls;
}

test('adopted selections distinguish duplicate names and sanitize registry text', async () => {
    const projects = ['tests', 'tests/fixtures'].map((dir) => ({
        name: '\x1b[31mdemo\nproject', lifecycle: 'planned', path: path.resolve(dir),
    }));
    const calls = await runDirectoryFlow(['hunt', 'adopted', 1, 'menu', 'rescue', 'adopted', 0, 'exit'], {
        projects,
        inspect: ({ options }, choice) => {
            if (typeof choice !== 'number') return;
            assert.equal(options[0].label, 'demo project [planned]');
            assert.notEqual(options[0].hint, options[1].hint);
        },
    });
    assert.deepEqual(calls, [['hunt', projects[1].path], ['rescue', projects[0].path]]);
});

test('empty and unavailable libraries allow back or manual entry without a registry write', async () => {
    const calls = await runDirectoryFlow(['hunt', 'adopted', 'back', 'adopted', 'enter', 'exit'], { input: 'tests' });
    assert.deepEqual(calls, [['hunt', path.resolve('tests')]]);
    assert.deepEqual(await runDirectoryFlow(['rescue', 'adopted', 'cancel', 'back', 'exit'], {
        projects: new Error('private path'),
        inspect: ({ message }) => assert.doesNotMatch(message, /private path/),
    }), []);
});

test('missing adopted paths use the recovery menu without dispatching a scan', async () => {
    const projects = [{ name: 'gone', lifecycle: 'paused', path: path.resolve('package.json/missing') }];
    assert.deepEqual(await runDirectoryFlow(['hunt', 'adopted', 0, 'menu', 'exit'], { projects }), []);
});

test('files require explicit parent selection and the parent is validated again', async () => {
    const input = 'tests/fixtures/demo-project/package.json';
    assert.deepEqual(await runDirectoryFlow(['rescue', 'enter', 'cancel', 'back', 'exit'], { input }), []);
    assert.deepEqual(await runDirectoryFlow(['rescue', 'enter', 'parent', 'exit'], { input }),
        [['rescue', path.resolve('tests/fixtures/demo-project')]]);
    assert.deepEqual(await runDirectoryFlow(['stray', 'enter', 'parent', 'menu', 'exit'], { input }), []);
});

test('single-project discovery switches actions, scans only on request or goes back', async () => {
    const input = 'tests/fixtures/demo-project';
    for (const action of ['hunt', 'rescue']) {
        assert.deepEqual(await runDirectoryFlow(['stray', 'enter', action, 'exit'], { input }),
            [[action, path.resolve(input)]]);
    }
    assert.deepEqual(await runDirectoryFlow(['stray', 'enter', 'scan', 'exit'], { input }),
        [['stray', path.resolve(input), { promptToSave: true, scanConfirmed: true }]]);
    assert.deepEqual(await runDirectoryFlow(['stray', 'enter', 'choose', 'back', 'exit'], { input }), []);
});

test('results switch between Hunt and Rescue on the same directory until another is chosen', async () => {
    const dir = path.resolve('tests');
    const calls = await runDirectoryFlow([
        'hunt', 'enter', 'rescue', 'hunt', 'another', 'current', 'rescue', 'another', 'enter', 'cancel', 'exit',
    ], { input: 'tests' });
    assert.deepEqual(calls, [
        ['hunt', dir], ['rescue', dir], ['hunt', dir], ['hunt', process.cwd()],
        ['rescue', process.cwd()], ['rescue', dir],
    ]);
});

test('Stray results offer both actions using the selected discovery row without rescanning', async () => {
    const directory = path.resolve('tests/fixtures/demo-project');
    const discovered = [{ name: '\x1b[31mdemo\nproject', directory }];
    for (const action of ['hunt', 'rescue']) {
        const calls = await runDirectoryFlow([
            'stray', 'enter', action, 'back', action, 0, 'exit',
        ], {
            input: 'tests/fixtures',
            discovered,
            inspect: ({ options }, choice) => {
                if (choice === 0) assert.equal(options[0].label, 'demo project');
            },
        });
        assert.equal(calls.length, 2);
        assert.equal(calls[0][0], 'stray');
        assert.deepEqual(calls[1], [action, directory]);
    }
});

test('empty discovery offers another scan without project actions', async () => {
    const calls = await runDirectoryFlow(['stray', 'enter', 'another', 'back', 'exit'], {
        input: 'tests/fixtures',
        inspect: ({ options }, choice) => {
            if (choice === 'another') assert.deepEqual(options.map(({ value }) => value), ['another', 'menu', 'exit']);
        },
    });
    assert.equal(calls.length, 1);
});

test('cancelled discovery goes straight back to the main menu', async () => {
    const calls = await runDirectoryFlow(['stray', 'enter', 'exit'], {
        input: 'tests/fixtures', discovered: null,
        inspect: ({ options }, choice) => {
            if (choice === 'exit') assert.ok(options.some(({ value }) => value === 'stray'));
        },
    });
    assert.equal(calls.length, 1);
});

test('a stale discovery selection offers recovery and retries with the original path', async () => {
    const directory = path.resolve('tests/fixtures/missing-project');
    const initialValues = [];
    const calls = await runDirectoryFlow(['stray', 'enter', 'hunt', 0, 'retry', 'exit'], {
        discovered: [{ name: 'gone', directory }],
        input: ({ initialValue }) => {
            initialValues.push(initialValue);
            return 'tests/fixtures';
        },
        inspect: ({ message, options }, choice) => {
            if (choice !== 'retry') return;
            assert.match(message, /Directory not found/);
            assert.deepEqual(options.map(({ value }) => value), ['retry', 'choose', 'menu', 'exit']);
        },
    });
    assert.deepEqual(initialValues, [undefined, directory]);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1], ['hunt', path.resolve('tests/fixtures')]);
});

test('menu validation stops at a linked ancestor before accessing its descendants', () => {
    const link = path.resolve('linked');
    const visited = [];
    const issue = directoryIssue(path.join(link, 'project'), {
        lstatSync(component) {
            visited.push(component);
            return { isSymbolicLink: () => component === link };
        },
    });
    assert.match(issue, /link/);
    assert.equal(visited.at(-1), link);
});

test('leaving stale project recovery does not retry or scan a fallback directory', async () => {
    for (const sequence of [['choose', 'back', 'exit'], ['cancel', 'back', 'exit'], ['menu', 'exit'], ['exit']]) {
        const calls = await runDirectoryFlow(['stray', 'enter', 'rescue', 0, ...sequence], {
            discovered: [{ name: 'gone', directory: path.resolve('tests/fixtures/missing-project') }],
            input: 'tests/fixtures',
        });
        assert.equal(calls.length, 1);
    }
});
