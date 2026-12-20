import fs from 'node:fs';
import path from 'node:path';

import { runGit } from './git.js';

const MAX_README_DESCRIPTION = 240;

function findFile(directory, names, fileSystem) {
    try {
        const entries = fileSystem.readdirSync(directory, { withFileTypes: true });
        const wanted = new Map(names.map((name) => [name.toLowerCase(), name]));
        return entries.find((entry) => entry.isFile() && wanted.has(entry.name.toLowerCase()))?.name ?? null;
    } catch {
        return null;
    }
}

function readManifest(project, fileSystem) {
    const manifestName = findFile(project, ['package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod'], fileSystem);
    if (!manifestName) return { name: null, data: null, error: null };

    const manifestPath = path.join(project, manifestName);
    try {
        const content = fileSystem.readFileSync(manifestPath, 'utf8');
        if (manifestName.toLowerCase() === 'package.json') {
            return { name: manifestName, data: JSON.parse(content), error: null };
        }
        return { name: manifestName, data: content, error: null };
    } catch {
        return { name: manifestName, data: null, error: `Unable to read or parse ${manifestName}.` };
    }
}

function detectStack(manifest) {
    if (!manifest.name) return { languages: [], frameworks: [] };
    if (manifest.name === 'package.json') {
        const dependencies = {
            ...(manifest.data?.dependencies || {}),
            ...(manifest.data?.devDependencies || {}),
        };
        const frameworks = Object.keys(dependencies)
            .filter((name) => /react|next|vite|vue|svelte|angular|express|fastify|nestjs/i.test(name))
            .map((name) => name.split('/').pop())
            .sort();
        return { languages: ['JavaScript'], frameworks: [...new Set(frameworks)] };
    }
    const languages = {
        'pyproject.toml': ['Python'],
        'Cargo.toml': ['Rust'],
        'go.mod': ['Go'],
    };
    return { languages: languages[manifest.name] || [], frameworks: [] };
}

function readReadme(project, fileSystem) {
    const readmeName = findFile(project, ['README.md', 'README'], fileSystem);
    if (!readmeName) return { present: false, description: null };

    try {
        const lines = fileSystem.readFileSync(path.join(project, readmeName), 'utf8').split(/\r?\n/);
        const description = lines
            .filter((line) => line.trim() && !line.trim().startsWith('#') && !line.trim().startsWith('```'))
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, MAX_README_DESCRIPTION);
        return { present: true, description: description || null };
    } catch {
        return { present: true, description: null };
    }
}

function hasDirectory(project, names, fileSystem) {
    try {
        return fileSystem.readdirSync(project, { withFileTypes: true })
            .some((entry) => entry.isDirectory() && names.includes(entry.name.toLowerCase()));
    } catch {
        return false;
    }
}

function recentCommits(project, gitRunner) {
    const result = gitRunner(project, ['log', '-5', '--format=%cI%x09%s']);
    const value = typeof result === 'string' ? result : result?.value;
    if (!value) return [];
    return value.split(/\r?\n/).filter(Boolean).map((line) => {
        const [date, ...subject] = line.split('\t');
        return { date, subject: subject.join('\t') };
    });
}

export function inspectProject(project, {
    fileSystem = fs,
    gitRunner = runGit,
} = {}) {
    const target = path.resolve(project);
    const manifest = readManifest(target, fileSystem);
    const warnings = manifest.error ? [manifest.error] : [];
    const packageData = manifest.name === 'package.json' && manifest.data ? manifest.data : null;

    return {
        stack: detectStack(manifest),
        readme: readReadme(target, fileSystem),
        scripts: packageData?.scripts || {},
        tests: {
            present: Boolean(packageData?.scripts?.test) || hasDirectory(target, ['test', 'tests', '__tests__'], fileSystem),
        },
        docs: {
            present: hasDirectory(target, ['docs', 'documentation'], fileSystem),
        },
        recentCommits: recentCommits(target, gitRunner),
        warnings,
    };
}
