import { sanitizeText } from '../lib/output.js';
import { resolveProject } from '../lib/registry.js';
import { completeTask, listCompletedTasks, reopenTask } from '../lib/task-completion.js';
import { hiddenRules, restoreTask } from '../lib/task-visibility.js';
import { findTodos, hideTask } from '../lib/todos.js';

export async function tasksAction(action, identifier, id, options = {}) {
    try {
        const project = resolveProject(identifier, options.registryPath);
        if (action === 'completed') {
            const { items, warnings } = await listCompletedTasks(project, options.marker);
            for (const warning of warnings) console.error(`Warning: ${sanitizeText(warning)}`);
            if (!items.length) console.log('No completed tasks.');
            for (const item of items) {
                const owner = item.ref && item.assignee ? ` (@${item.assignee})` : '';
                console.log(sanitizeText(`[${item.id}] ${item.status} · ${item.completedAt} · ${item.file}:${item.line} ${item.marker}${owner} ${item.text ?? ''}`.trimEnd()).replaceAll('\n', ' '));
            }
            return;
        }
        if (action === 'hidden') {
            if (!hiddenRules(project).length) {
                console.log('No hidden task rules.');
                return;
            }
            const result = await findTodos(project.path, { project, allTasks: true, marker: options.marker });
            for (const warning of result.warnings) console.error(`Warning: ${sanitizeText(warning)}`);
            for (const rule of result.hidden) {
                const owner = rule.ref && rule.assignee ? ` (@${rule.assignee})` : '';
                console.log(sanitizeText(`[${rule.id}] ${rule.status} · ${rule.file}:${rule.line} ${rule.marker}${owner} ${rule.text ?? ''}`.trimEnd()));
            }
            return;
        }
        if (action === 'complete') {
            await completeTask(project, id, options.registryPath, options.marker);
            console.log('Task completed locally. Source files are unchanged.');
        } else if (action === 'reopen') {
            reopenTask(project, id, options.registryPath);
            console.log('Task reopened. Existing path filters still apply.');
        } else if (action === 'hide') {
            await hideTask(project, id, options.registryPath, options.marker);
            console.log('Task hidden. It remains unfinished.');
        } else if (action === 'restore') {
            restoreTask(project, id, options.registryPath);
            console.log('Hide rule removed. Existing path filters still apply.');
        }
        console.log('Run catnip stats --refresh to update counts.');
    } catch (error) {
        console.error(sanitizeText(error.message));
        process.exitCode = 2;
    }
}
