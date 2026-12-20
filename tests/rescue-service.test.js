import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createUiServices } from '../commands/ui.js';
import { buildRescueReport } from '../lib/rescue.js';

function createProjectFixture() {
    const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'catnip-rescue-service-'));
    fs.writeFileSync(path.join(projectPath, 'README.md'), '# Example project\n');
    fs.writeFileSync(path.join(projectPath, 'app.js'), '// TODO: handle network failures\n');
    return projectPath;
}

test('shared rescue service returns structured project data without writing to stdout', async (t) => {
    const projectPath = createProjectFixture();
    t.after(() => fs.rmSync(projectPath, { recursive: true, force: true }));
    const logs = [];
    const originalLog = console.log;
    console.log = (...values) => logs.push(values.join(' '));

    let report;
    try {
        report = await createUiServices().rescue(projectPath);
    } finally {
        console.log = originalLog;
    }

    assert.equal(report.command, 'rescue');
    assert.equal(report.data.path, projectPath);
    assert.equal(report.data.tasks.count, 1);
    assert.match(report.data.nextStep, /handle network failures/);
    assert.deepEqual(logs, []);
});

test('shared rescue service reports invalid project paths explicitly', async (t) => {
    const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'catnip-rescue-invalid-'));
    t.after(() => fs.rmSync(projectPath, { recursive: true, force: true }));

    await assert.rejects(
        buildRescueReport(path.join(projectPath, 'missing')),
        (error) => error.code === 'CATNIP_INVALID_PROJECT' && /not a valid project directory/.test(error.message),
    );
});
