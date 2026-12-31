import { intro, outro, log } from '@clack/prompts';
import fsSync from 'node:fs';
import path from 'path';

import { DEFAULT_MARKERS, findTodos } from '../lib/todos.js';
import { sanitizeText } from '../lib/output.js';
import { taskFilterSummary } from '../lib/reports.js';
import { createProgress } from '../lib/ui/progress.js';
import { isInteractiveTerminal } from '../lib/ui/terminal.js';
import { createTheme } from '../lib/ui/theme.js';
import { errorMascot, resultMascot } from '../lib/ui/mascots.js';

export { DEFAULT_MARKERS, findTodos };
const TAG_SEVERITY = DEFAULT_MARKERS.concat('TASK');

export function validateGroupBy(value) {
    return !value || value === 'file' || value === 'marker';
}

export async function huntAction(directory = process.cwd(), options = {}) {
    if (!validateGroupBy(options.groupBy)) {
        console.error(`Invalid group-by value "${sanitizeText(options.groupBy)}". Use "file" or "marker".`);
        process.exitCode = 2;
        return;
    }
    const interactive = isInteractiveTerminal();
    const theme = createTheme();
    if (interactive) intro(theme.warning(' 🐱 catnip hunt '));
    const targetDir = path.resolve(directory);

    if (!fsSync.existsSync(targetDir) || !fsSync.statSync(targetDir).isDirectory()) {
        log.error(sanitizeText(`"${targetDir}" is not a valid directory.`));
        process.exitCode = 2;
        return;
    }

    const progress = createProgress({ interactive });
    progress.start('Sniffing out TODOs...');
    let result;
    try {
        result = await findTodos(targetDir, options);
    } catch (error) {
        if (['CATNIP_INVALID_PATTERN', 'CATNIP_INVALID_SEARCH', 'CATNIP_INVALID_ASSIGNEE', 'CATNIP_INVALID_VISIBILITY'].includes(error.code)) {
            progress.stop();
            console.error(error.message);
            process.exitCode = 2;
            return;
        }
        if (error?.name === 'AbortError' || error?.code === 'ABORT_ERR') progress.cancel(`${errorMascot()} Scan cancelled.`);
        else progress.fail(`${errorMascot()} Scan failed.`);
        throw error;
    }
    const { files, todos, warnings, groups } = result;
    const filtered = result.pathFilters || result.assignee || result.search || result.hiddenCount || result.completedCount;
    if (filtered) {
        progress.stop(`Found ${todos.length} matching item(s).`);
        console.log(taskFilterSummary(result, todos.length));
    } else {
        progress.stop(`Found ${todos.length} item(s) across ${files.length} file(s).`);
    }

    for (const warning of warnings) {
        if (interactive) log.warn(sanitizeText(warning));
        else console.error(`Warning: ${sanitizeText(warning)}`);
    }

    const displayTodos = groups
        ? Object.entries(groups).flatMap(([group, entries]) => [{ group }, ...entries])
        : [...todos];

    if (options.showHidden) displayTodos.push({ group: `Hidden tasks (${result.shownHidden.length})` }, ...result.shownHidden);
    if (options.showCompleted) displayTodos.push({ group: `Completed tasks (${result.shownCompleted.length})` }, ...result.shownCompleted);
    for (const todo of displayTodos) {
        if (todo.group) {
            console.log(`\n${theme.heading(sanitizeText(todo.group))}`);
            continue;
        }
        const file = sanitizeText(todo.file);
        const text = sanitizeText(todo.text);
        const id = options.showIds || todo.hidden || todo.completed ? `[${todo.id}] ${todo.ambiguous ? '(ambiguous) ' : ''}` : '';
        const owner = id && todo.ref && todo.assignee ? ` (@${todo.assignee})` : '';
        console.log(`${id}${theme.heading(file)}:${todo.line} ${formatTag(todo.tag, theme)}${owner} ${text}`);
    }

    const counts = TAG_SEVERITY.map(tag => `${todos.filter(todo => todo.tag === tag).length} ${tag}`);
    console.log(`\n${theme.metadata(counts.join(' · '))}`);
    if (interactive) outro(`${resultMascot(todos.length)} ${todos.length || filtered ? 'Hunt complete.' : 'All clear - no strays found.'}`);
}

function formatTag(tag, theme) {
    switch (tag) {
        case 'FIXME': return theme.error(' FIXME ');
        case 'HACK': return theme.warning(' HACK ');
        case 'TODO': return theme.success(' TODO ');
        default: return theme.metadata(` ${tag} `);
    }
}
