import { checkProject, invalidateTaskCount } from './project-filters.js';
import { updateRegistry } from './registry.js';
import { resolveTaskStates, transitionTask } from './task-lifecycle.js';
import { completedRules, hiddenRules } from './task-visibility.js';
import { findTodos } from './todos.js';

export async function listCompletedTasks(project, marker) {
    const completed = completedRules(project);
    if (!completed.length) return { items: [], warnings: [] };
    const result = await findTodos(project.path, { project, allTasks: true, marker });
    return { items: result.completed, warnings: result.warnings };
}

export async function completeTask(expected, id, registryPath, marker) {
    const { todos } = await findTodos(expected.path, { project: expected, allTasks: true, showIds: true, marker });
    return updateRegistry((registry) => {
        const project = checkProject(registry, expected);
        const hidden = hiddenRules(project);
        const completed = completedRules(project, hidden);
        const entry = resolveTaskStates(todos, hidden, completed, []).get(id);
        transitionTask(entry, 'complete');
        const { file, tag, line } = entry.task;
        project.completedTasks = [...completed, { id, file, marker: tag, line, completedAt: new Date().toISOString() }];
        completedRules(project, hidden);
        invalidateTaskCount(project);
        return project;
    }, registryPath);
}

export function reopenTask(expected, id, registryPath) {
    return updateRegistry((registry) => {
        const project = checkProject(registry, expected);
        const completed = completedRules(project);
        const remaining = completed.filter((rule) => rule.id !== id);
        if (remaining.length === completed.length) throw new Error('Completed task not found. Check the full task ID.');
        if (remaining.length) project.completedTasks = remaining;
        else delete project.completedTasks;
        invalidateTaskCount(project);
        return project;
    }, registryPath);
}
