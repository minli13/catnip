import { sanitizeText } from '../lib/output.js';
import { resolveProject } from '../lib/registry.js';
import { hiddenRules, restoreTask } from '../lib/task-visibility.js';
import { findTodos, hideTask } from '../lib/todos.js';

export async function tasksAction(action, identifier, id, options = {}) {
    try {
        const project = resolveProject(identifier, options.registryPath);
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
        if (action === 'hide') {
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
