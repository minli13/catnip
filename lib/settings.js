import os from 'node:os';
import path from 'node:path';

import { readJsonFile, writeJsonFile } from './storage.js';

export const SETTINGS_PATH = path.join(os.homedir(), '.catnip', 'settings.json');
export const DEFAULT_SETTINGS = {
    activityBoundaries: { active: 7, idle: 30, sleeping: 60 },
    scanDepth: 1,
    maxFileSize: 1024 * 1024,
    ignorePatterns: [],
    editor: { command: null, args: [] },
    color: 'auto',
    animation: 'auto',
};

function validateSettings(settings) {
    const boundaries = settings?.activityBoundaries;
    if (!settings || typeof settings !== 'object' ||
        !boundaries ||
        Number.isInteger(boundaries.active) === false || boundaries.active < 0 ||
        Number.isInteger(boundaries.idle) === false || boundaries.idle <= boundaries.active ||
        Number.isInteger(boundaries.sleeping) === false || boundaries.sleeping <= boundaries.idle ||
        !Number.isInteger(settings.scanDepth) || settings.scanDepth < 0 ||
        !Number.isInteger(settings.maxFileSize) || settings.maxFileSize < 1 ||
        !['auto', 'always', 'never'].includes(settings.color) ||
        !['auto', 'always', 'never'].includes(settings.animation) ||
        !Array.isArray(settings.ignorePatterns) || settings.ignorePatterns.some((pattern) => typeof pattern !== 'string') ||
        !settings.editor ||
        (settings.editor.command !== null && (typeof settings.editor.command !== 'string' || !settings.editor.command.trim())) ||
        !Array.isArray(settings.editor.args) || settings.editor.args.some((arg) => typeof arg !== 'string')) {
        throw new Error('Settings are invalid.');
    }
    return settings;
}

export function readSettings(filePath = SETTINGS_PATH) {
    const state = readJsonFile(filePath, DEFAULT_SETTINGS);
    if (!state.valid) return false;
    return validateSettings({
        ...DEFAULT_SETTINGS,
        ...state.value,
        activityBoundaries: { ...DEFAULT_SETTINGS.activityBoundaries, ...state.value.activityBoundaries },
        editor: { ...DEFAULT_SETTINGS.editor, ...state.value.editor },
    });
}

export function writeSettings(settings, filePath = SETTINGS_PATH) {
    const merged = {
        ...DEFAULT_SETTINGS,
        ...settings,
        activityBoundaries: { ...DEFAULT_SETTINGS.activityBoundaries, ...settings.activityBoundaries },
        editor: { ...DEFAULT_SETTINGS.editor, ...settings.editor },
    };
    validateSettings(merged);
    writeJsonFile(filePath, merged);
    return merged;
}

export function setSetting(key, value, filePath = SETTINGS_PATH) {
    const settings = readSettings(filePath);
    if (settings === false) throw new Error(`Settings file is invalid and was preserved: ${filePath}`);
    const next = { ...settings };
    if (key === 'scanDepth' || key === 'maxFileSize') {
        const number = Number(value);
        if (!Number.isInteger(number) || number < 0 || (key === 'maxFileSize' && number < 1)) throw new Error(`${key} must be a non-negative whole number.`);
        next[key] = number;
    } else if (key === 'color' || key === 'animation') {
        if (!['auto', 'always', 'never'].includes(value)) throw new Error(`${key} must be auto, always, or never.`);
        next[key] = value;
    } else if (key === 'editor') {
        if (!value) throw new Error('editor must be a command.');
        next.editor = { command: value, args: [] };
    } else {
        throw new Error(`Unknown setting: ${key}`);
    }
    return writeSettings(next, filePath);
}

export function resetSetting(key, filePath = SETTINGS_PATH) {
    if (!Object.hasOwn(DEFAULT_SETTINGS, key)) throw new Error(`Unknown setting: ${key}`);
    const settings = readSettings(filePath);
    if (settings === false) throw new Error(`Settings file is invalid and was preserved: ${filePath}`);
    return writeSettings({ ...settings, [key]: DEFAULT_SETTINGS[key] }, filePath);
}
