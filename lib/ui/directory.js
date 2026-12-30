import fs from 'node:fs';
import path from 'node:path';

import { isProjectDirectory } from '../discovery.js';
import { sanitizeText } from '../output.js';
import { mascot } from './mascots.js';
import { wrapText } from './terminal.js';

const fileIssue = `${mascot('confused')} Expected a directory, not a file.`;

export function directoryIssue(directory, fileSystem = fs) {
    try {
        const absolute = path.resolve(directory);
        const root = path.parse(absolute).root;
        let parent = root;
        // lstat only checks the final component, so inspect ancestors before descending.
        for (const component of absolute.slice(root.length).split(path.sep).slice(0, -1)) {
            parent = path.join(parent, component);
            if (fileSystem.lstatSync(parent).isSymbolicLink()) return `${mascot('confused')} Choose a directory instead of a link.`;
        }
        const entry = fileSystem.lstatSync(absolute);
        if (entry.isSymbolicLink()) return `${mascot('confused')} Choose a directory instead of a link.`;
        if (!entry.isDirectory()) return entry.isFile() ? fileIssue : `${mascot('confused')} Choose a directory.`;
        fileSystem.opendirSync(absolute).closeSync();
    } catch (error) {
        if (error.code === 'ENOENT') return `${mascot('sad')} Directory not found.`;
        if (error.code === 'ENOTDIR') return `${mascot('confused')} Part of this path is not a directory.`;
        if (error.code === 'EACCES' || error.code === 'EPERM') return `${mascot('sad')} Permission denied. Check directory access.`;
        return `${mascot('sad')} Could not read this directory.`;
    }
}

async function chooseAdopted(getProjects, prompts, isCancelled, width) {
    let projects;
    let message = `${mascot('curious')} Choose an adopted project`;
    try {
        projects = getProjects();
        if (projects.some((project) => !path.isAbsolute(project.path))) throw new Error('Invalid project path');
        if (!projects.length) message = `${mascot('confused')} No adopted projects yet. Use catnip adopt <path>.`;
    } catch {
        projects = [];
        message = `${mascot('sad')} Could not read your library. You can still enter a path.`;
    }
    const options = projects.map((project, index) => ({
        value: index,
        label: sanitizeText(`${project.name} [${project.lifecycle}]`).replaceAll('\n', ' '),
        hint: sanitizeText(project.path).replaceAll('\n', ' '),
    }));
    if (!projects.length) options.push({ value: 'enter', label: 'Enter a path' });
    options.push({ value: 'back', label: 'Back' });
    const selected = await prompts.select({ message: wrapText(message, width), options });
    if (isCancelled(selected) || selected === 'back') return null;
    return selected === 'enter' ? undefined : projects[selected].path;
}

export async function chooseDirectory({ choice, savedRoot, initialValue, reuseDirectory, prompts, isCancelled, interrupted, width, getProjects }) {
    const stray = choice === 'stray';
    const target = stray ? 'projects folder' : 'project directory';
    const saved = stray && typeof savedRoot === 'string' && savedRoot && !directoryIssue(savedRoot)
        ? path.resolve(savedRoot) : null;
    const options = [
        { value: 'current', label: 'Current directory', hint: sanitizeText(process.cwd()) },
        { value: 'enter', label: 'Enter a path' },
    ];
    if (!stray) options.push({ value: 'adopted', label: 'Choose an adopted project' });
    options.push({ value: 'back', label: 'Back' });
    if (saved) options.unshift({ value: 'saved', label: 'Saved projects folder', hint: sanitizeText(saved) });

    while (!interrupted()) {
        const source = reuseDirectory ? 'reuse' : await prompts.select({
            message: wrapText(`${mascot('curious')} Choose a ${target}`, width),
            options,
        });
        if (isCancelled(source) || source === 'back') return;
        let value = reuseDirectory;
        reuseDirectory = undefined;
        if (source === 'saved') value = saved;
        if (source === 'current') value = process.cwd();
        if (source === 'adopted') {
            value = await chooseAdopted(getProjects, prompts, isCancelled, width);
            if (value === null) continue;
        }
        while (!interrupted()) {
            if (value === undefined) {
                value = await prompts.text({
                    message: wrapText(`Enter a ${target} (Esc to go back):`, width),
                    initialValue: initialValue && sanitizeText(initialValue).replaceAll('\n', ' '),
                    validate: (input) => input?.trim() ? undefined : `${mascot('confused')} Enter a ${target}.`,
                });
                if (isCancelled(value)) break;
                if (!value?.trim()) break;
            }
            const directory = path.resolve(value);
            const issue = directoryIssue(directory);
            if (!issue) {
                if (!stray || !isProjectDirectory(directory)) return { directory, promptToSave: stray && directory !== saved };
                const action = await prompts.select({
                    message: wrapText(`${mascot('confused')} This looks like a single project. Stray usually scans a parent folder.`, width),
                    options: [
                        { value: 'rescue', label: 'Rescue this project' },
                        { value: 'hunt', label: 'Hunt for unfinished tasks' },
                        { value: 'choose', label: 'Choose another directory' },
                        { value: 'scan', label: 'Scan anyway' },
                        { value: 'menu', label: 'Main menu' },
                    ],
                });
                if (isCancelled(action) || action === 'choose') break;
                if (action === 'menu') return;
                if (action === 'scan') return { directory, scanConfirmed: true, promptToSave: directory !== saved };
                return { directory, action };
            }

            initialValue = sanitizeText(value).replaceAll('\n', ' ');
            const recovery = await prompts.select({
                message: wrapText(`${issue} ${initialValue}`, width),
                options: [
                    ...(issue === fileIssue ? [{
                        value: 'parent',
                        label: 'Use parent directory',
                        hint: sanitizeText(path.dirname(directory)).replaceAll('\n', ' '),
                    }] : []),
                    { value: 'retry', label: 'Try again' },
                    { value: 'choose', label: 'Choose another directory' },
                    { value: 'menu', label: 'Main menu' },
                    { value: 'exit', label: 'Exit' },
                ],
            });
            if (isCancelled(recovery) || recovery === 'choose') break;
            if (recovery === 'menu') return;
            if (recovery === 'exit') return { exit: true };
            value = recovery === 'parent' ? path.dirname(directory) : undefined;
        }
    }
}
