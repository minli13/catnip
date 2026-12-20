import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createReport, renderJson, renderMarkdownRescue, writeReport } from '../lib/reports.js';

const data = {
    name: 'demo',
    path: '/tmp/demo',
    activity: { label: 'unknown', source: 'unknown' },
    tasks: { count: 1, items: [] },
    intelligence: {
        stack: { languages: ['JavaScript'], frameworks: ['vite'] },
        readme: { present: true, description: 'A demo project.' },
        tests: { present: true },
        docs: { present: false },
        scripts: { test: 'node test.js' },
        recentCommits: [],
    },
    nextStep: 'Review the task.',
};

test('reports provide deterministic JSON and Markdown output', () => {
    const report = createReport('rescue', data, ['warning'], true);
    const json = renderJson(report);
    const markdown = renderMarkdownRescue(report);

    assert.equal(JSON.parse(json).schemaVersion, 1);
    assert.match(json, /"partial": true/);
    assert.match(markdown, /# Rescue report: demo/);
    assert.match(markdown, /`test`: node test\.js/);
});

test('Markdown rendering sanitizes manifest-derived intelligence values', () => {
    const report = createReport('rescue', {
        ...data,
        intelligence: {
            ...data.intelligence,
            stack: { languages: ['JavaScript\u001b[31m'], frameworks: ['vite\u001b[0m'] },
        },
    });
    const markdown = renderMarkdownRescue(report);

    assert.equal(markdown.includes('\u001b'), false);
    assert.match(markdown, /JavaScript/);
    assert.match(markdown, /vite/);
});

test('writeReport refuses to overwrite an existing destination', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'catnip-report-'));
    const output = path.join(directory, 'report.md');

    try {
        writeReport(output, 'first');
        assert.equal(await readFile(output, 'utf8'), 'first');
        assert.throws(() => writeReport(output, 'second'), /Refusing to overwrite/);
        assert.equal(fs.readFileSync(output, 'utf8'), 'first');
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});
