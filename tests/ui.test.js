import assert from 'node:assert/strict';
import test from 'node:test';

import { renderBanner } from '../lib/ui/banner.js';
import { activityMascot, completionMascot, errorMascot, mascot, resultMascot } from '../lib/ui/mascots.js';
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
                return 'hunt';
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
                return 'hunt';
            },
            text: () => '',
            outro: () => calls.push(['outro']),
        },
        actions: { hunt: () => calls.push(['hunt']) },
    });

    assert.equal(result, 'hunt');
    assert.equal(calls[0][0], 'intro');
    assert.equal(calls[0][1].includes('\u001b'), false);
    assert.deepEqual(calls.slice(1), [['select'], ['hunt'], ['outro']]);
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

test('welcome menu routes implemented actions and hides unavailable features', async () => {
    const calls = [];
    const prompts = {
        intro: () => calls.push('intro'),
        select: ({ options }) => {
            assert.deepEqual(options.map((option) => option.value), ['stray', 'hunt', 'rescue']);
            return 'hunt';
        },
        text: () => '',
        outro: (message) => calls.push(['outro', message]),
    };

    const result = await runWelcomeMenu({
        interactive: true,
        prompts,
        actions: { hunt: () => calls.push('hunt') },
        output: { log() {} },
    });

    assert.equal(result, 'hunt');
    assert.deepEqual(calls, ['intro', 'hunt', ['outro', `${mascot('idle')} See you next time.`]]);
});

test('welcome menu skips the farewell on failed actions and blank rescue input', async () => {
    const previousExitCode = process.exitCode;
    try {
        for (const path of ['missing', '', '   ']) {
            process.exitCode = 0;
            const calls = [];
            await runWelcomeMenu({
                interactive: true,
                prompts: {
                    intro() {},
                    select: () => 'rescue',
                    text: () => path,
                    outro: (message) => calls.push(message),
                },
                actions: { rescue: () => { calls.push('rescue'); process.exitCode = 2; } },
            });
            assert.deepEqual(calls, path === 'missing' ? ['rescue'] : [`${mascot('confused')} Enter a project directory.`]);
            assert.equal(process.exitCode, 2);
        }
    } finally {
        process.exitCode = previousExitCode;
    }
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

test('welcome menu handles cancelled rescue path without invoking rescue', async () => {
    const cancelled = Symbol('cancelled');
    const calls = [];
    const result = await runWelcomeMenu({
        interactive: true,
        prompts: {
            intro: () => {},
            select: () => 'rescue',
            text: () => cancelled,
            outro: (message) => calls.push(['outro', message]),
        },
        actions: { rescue: () => calls.push('rescue') },
        isCancelled: (value) => value === cancelled,
        output: { log() {} },
    });

    assert.equal(result, 'rescue');
    assert.deepEqual(calls, [['outro', `${mascot('idle')} See you next time.`]]);
});
