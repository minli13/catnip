import { sanitizeText } from '../lib/output.js';
import { changeFilters, savedFilters } from '../lib/project-filters.js';
import { resolveProject } from '../lib/registry.js';

export function filtersAction(action, identifier, options = {}) {
    try {
        const project = resolveProject(identifier, options.registryPath);
        const current = action === 'list' ? project : changeFilters(project, action, options, options.registryPath);
        const rules = savedFilters(current);
        console.log(`${sanitizeText(current.name)}: ${rules ? 'saved task filters' : 'no saved task filters'}`);
        if (rules) {
            for (const kind of ['include', 'exclude']) {
                for (const path of rules[kind]) console.log(`--${kind} "${path}"`);
            }
        }
        if (action !== 'list') console.log('Run catnip stats --refresh to update task counts.');
    } catch (error) {
        console.error(sanitizeText(error.message));
        process.exitCode = 2;
    }
}
