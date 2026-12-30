import { text, confirm, select, isCancel } from '@clack/prompts';
import fs from 'node:fs';
import path from 'node:path';

import { readConfig, writeConfig, resetProjectsRoot } from '../lib/config.js';
import { getProjectActivityDetails } from '../lib/activity.js';
import { discoverProjects, isProjectDirectory } from '../lib/discovery.js';
import { sanitizeText } from '../lib/output.js';
import { isInteractiveTerminal } from '../lib/ui/terminal.js';
import { createTheme } from '../lib/ui/theme.js';
import { activityMascot } from '../lib/ui/mascots.js';
import { rescueAction } from './rescue.js';

function isValidDirectory(directory) {
    try {
        return fs.existsSync(directory) && fs.statSync(directory).isDirectory();
    } catch {
        return false;
    }
}

export function resolveStrayDirectory(directory, {
    config = readConfig(),
    interactive = isInteractiveTerminal(),
} = {}) {
    if (directory) {
        const targetDir = path.resolve(directory);
        return isValidDirectory(targetDir)
            ? { targetDir, source: 'explicit' }
            : { error: `"${targetDir}" is not a valid directory.` };
    }

    if (config?.projectsRoot && isValidDirectory(config.projectsRoot)) {
        return { targetDir: path.resolve(config.projectsRoot), source: 'config' };
    }

    if (!interactive) {
        return { error: 'No valid projects directory was resolved. Provide a directory path or run in an interactive terminal.' };
    }

    return { needsPrompt: true, source: 'interactive' };
}

function setUsageError(message) {
    console.error(createTheme().error(sanitizeText(message)));
    process.exitCode = 2;
}

export function activityAge(date, now = Date.now()) {
    if (!date) return null;
    return Math.max(0, Math.floor((now - date.getTime()) / 86400000));
}

export function filterProjectsByMinimumAge(projects, minimumDays, now = Date.now()) {
    return projects.filter((project) => {
        const age = activityAge(project.activity.date, now);
        return age !== null && age >= minimumDays;
    });
}

export function activityMascotForAge(age) {
    return activityMascot(age !== null && age > 7 ? 'sleeping' : 'idle');
}

export async function strayAction(directory, options = {}) {
    const theme = createTheme();
    const configPath = options.configPath;
    const promptApi = options.prompts || { text, confirm, select, isCancel };
    const isPromptCancel = promptApi.isCancel || isCancel;
    const readConfigValue = options.config || readConfig(configPath);
    const writeConfigValue = options.writeConfig || writeConfig;
    const resetProjectsRootValue = options.resetProjectsRoot || resetProjectsRoot;

    if (!directory && options.reset) {
        try {
            resetProjectsRootValue(configPath);
        } catch (error) {
            setUsageError(error.message);
            return;
        }
        console.log('Projects root directory reset.');
        return;
    }

    const interactive = options.interactive ?? isInteractiveTerminal();
    const resolution = resolveStrayDirectory(directory, { config: readConfigValue, interactive });
    let targetDir = resolution.targetDir;
    let shouldSave = false;

    if (resolution.error) {
        setUsageError(resolution.error);
        return;
    }

    if (!targetDir && resolution.needsPrompt) {
        const selectedPath = await promptApi.select({
            message: 'Meow, which directory?',
            options: [
                { value: 'use current working directory', label: 'Use current working directory as projects root folder' },
                { value: 'enter a path', label: 'Enter a path as projects root folder' },
            ],
        });
        if (isPromptCancel(selectedPath)) return;

        if (selectedPath === 'use current working directory') {
            targetDir = process.cwd();
        } else {
            const projectsRoot = await promptApi.text({ message: 'Enter projects root folder: ' });
            if (isPromptCancel(projectsRoot) || !projectsRoot) return;
            targetDir = path.resolve(projectsRoot);
        }

        if (!isValidDirectory(targetDir)) {
            setUsageError(`"${targetDir}" is not a valid directory.`);
            return;
        }
    }

    if (interactive && (resolution.needsPrompt || options.promptToSave)) {
        const saveDirectory = await promptApi.confirm({
            message: `Save ${sanitizeText(targetDir)} as the projects root for future commands?`,
        });
        if (isPromptCancel(saveDirectory)) return;
        shouldSave = saveDirectory;
    }

    let minimumDays;
    if (options.days !== undefined) {
        minimumDays = Number(options.days);
        if (!Number.isInteger(minimumDays) || minimumDays < 0) {
            setUsageError('--days must be a non-negative whole number.');
            return;
        }
    }

    console.log(theme.metadata(`Scanning ${sanitizeText(targetDir)}`));

    if (!options.scanConfirmed && isProjectDirectory(targetDir)) {
        if (!interactive) {
            setUsageError(`"${sanitizeText(targetDir)}" looks like a single project. Provide its parent directory or run interactively to confirm scanning it.`);
            return;
        }
        const proceed = await confirm({
            message: 'This looks like a single project, not a projects folder. Proceed anyway?',
        });
        if (isCancel(proceed) || !proceed) return;
    }

    if (shouldSave) {
        try {
            writeConfigValue({ projectsRoot: targetDir }, configPath);
        } catch (error) {
            setUsageError(error.message);
            return;
        }
    }

    const { projects, warnings } = discoverProjects(targetDir);
    for (const warning of warnings) console.log(theme.warning(`Warning: ${sanitizeText(warning)}`));

    if (projects.length === 0) {
        console.log(theme.error('No recognized project subdirectories found in that folder.'));
        if (options.returnProjects) return [];
        return;
    }

    const rows = projects.map((project) => ({
        ...project,
        activity: getProjectActivityDetails(project.directory),
    }));

    const filteredRows = minimumDays === undefined
        ? rows
        : filterProjectsByMinimumAge(rows, minimumDays);

    if (filteredRows.length === 0) {
        console.log(theme.metadata('No projects meet the requested inactivity threshold.'));
        return;
    }

    const sortByActivity = (a, b) => {
        const aTime = a.activity.date?.getTime() ?? Number.POSITIVE_INFINITY;
        const bTime = b.activity.date?.getTime() ?? Number.POSITIVE_INFINITY;
        return aTime - bTime;
    };

    if (options.rank) {
        console.log('Ranking most neglected projects...');
        filteredRows.sort(sortByActivity);
    } else if (options.unrank) {
        console.log('Ranking least neglected projects...');
        filteredRows.sort((a, b) => sortByActivity(b, a));
    } else {
        filteredRows.sort(sortByActivity);
    }

    console.log(theme.metadata(`\nContents of ${sanitizeText(targetDir)}:`));
    filteredRows.slice(0, 10).forEach((project) => {
        const age = activityAge(project.activity.date);
        const activity = age === null ? 'activity unknown' : `active ${age} day${age === 1 ? '' : 's'} ago`;
        const face = interactive ? `${activityMascotForAge(age)} ` : '';
        console.log(theme.metadata(`  ${face}- ${sanitizeText(project.name)} (${activity}; source: ${project.activity.source})`));
        for (const warning of project.activity.warnings) {
            console.log(theme.warning(`    Warning: ${sanitizeText(warning)}`));
        }
    });
    if (filteredRows.length > 10) console.log(theme.metadata('  ...and more'));

    if (options.returnProjects) return filteredRows;
    if (!interactive) return;

    const action = await promptApi.select({
        message: 'Inspect a stray project?',
        options: [
            { value: 'inspect', label: 'Rescue a project' },
            { value: 'exit', label: 'Done for now' },
        ],
    });
    if (isPromptCancel(action) || action === 'exit') return;

    const project = await promptApi.select({
        message: 'Select a project to rescue:',
        options: filteredRows.slice(0, 10).map((item) => ({ value: item.name, label: item.name })),
    });
    if (isPromptCancel(project)) return;
    const selectedProject = filteredRows.find((item) => item.name === project);
    if (selectedProject) await (options.rescue || rescueAction)(selectedProject.directory);
}
