import assert from 'node:assert/strict';
import test from 'node:test';

import { renderBanner } from '../lib/ui/banner.js';
import { activityMascot, completionMascot, errorMascot, mascot, resultMascot } from '../lib/ui/mascots.js';
import { runWelcomeMenu } from '../lib/ui/menu.js';
import { createProgress } from '../lib/ui/progress.js';
import { createTheme, DESIGN_TOKENS } from '../lib/ui/theme.js';
import { wrapText } from '../lib/ui/terminal.js';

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
    try {
        delete process.env.NO_COLOR;
        delete process.env.CATNIP_PLAIN;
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
        options: { plain: true, width: 12 },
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

test('non-interactive progress is static and side-effect free', () => {
    const progress = createProgress({ interactive: false });

    assert.doesNotThrow(() => {
        progress.start('working');
        progress.stop('done');
    });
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

test('welcome menu routes implemented actions and hides unavailable features', async () => {
    const calls = [];
    const prompts = {
        intro: () => calls.push('intro'),
        select: ({ options }) => {
            assert.deepEqual(options.map((option) => option.value), ['stray', 'hunt', 'rescue']);
            return 'hunt';
        },
        text: () => '',
        outro: () => calls.push('outro'),
    };

    const result = await runWelcomeMenu({
        interactive: true,
        prompts,
        actions: { hunt: () => calls.push('hunt') },
        output: { log() {} },
    });

    assert.equal(result, 'hunt');
    assert.deepEqual(calls, ['intro', 'hunt', 'outro']);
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
            outro: () => calls.push('outro'),
        },
        actions: { hunt: () => calls.push('hunt'), rescue: () => calls.push('rescue') },
        isCancelled: (value) => value === cancelled,
        output: { log() {} },
    });

    assert.equal(result, 'cancelled');
    assert.deepEqual(calls, ['intro', 'outro']);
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
            outro: () => calls.push('outro'),
        },
        actions: { rescue: () => calls.push('rescue') },
        isCancelled: (value) => value === cancelled,
        output: { log() {} },
    });

    assert.equal(result, 'rescue');
    assert.deepEqual(calls, ['outro']);
});
