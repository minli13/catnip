import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { readSettings, resetSetting, setSetting, writeSettings } from '../lib/settings.js';

test('settings persist validated values and reset to defaults', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-settings-'));
    const settingsPath = path.join(root, 'settings.json');

    try {
        writeSettings({ scanDepth: 3, color: 'never' }, settingsPath);
        assert.equal(readSettings(settingsPath).scanDepth, 3);
        assert.equal(readSettings(settingsPath).color, 'never');
        setSetting('scanDepth', '5', settingsPath);
        assert.equal(readSettings(settingsPath).scanDepth, 5);
        resetSetting('scanDepth', settingsPath);
        assert.equal(readSettings(settingsPath).scanDepth, 1);
        assert.throws(() => setSetting('unknown', 'value', settingsPath), /Unknown setting/);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('invalid settings are preserved', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-settings-invalid-'));
    const settingsPath = path.join(root, 'settings.json');

    try {
        await writeFile(settingsPath, '{ invalid json');
        assert.equal(readSettings(settingsPath), false);
        assert.throws(() => writeSettings({ scanDepth: 2 }, settingsPath), /invalid and was preserved/);
        assert.equal(await readFile(settingsPath, 'utf8'), '{ invalid json');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('settings reject invalid boundaries, ignore patterns, and editor values', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'catnip-settings-validation-'));
    const settingsPath = path.join(root, 'settings.json');

    try {
        assert.throws(() => writeSettings({ activityBoundaries: { active: -1, idle: 0, sleeping: 0 } }, settingsPath), /invalid/i);
        assert.throws(() => writeSettings({ ignorePatterns: ['ok', 7] }, settingsPath), /invalid/i);
        assert.throws(() => writeSettings({ editor: { command: 7, args: ['ok'] } }, settingsPath), /invalid/i);
        assert.throws(() => writeSettings({ editor: { command: 'code', args: [7] } }, settingsPath), /invalid/i);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
