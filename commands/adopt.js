import { adoptProject } from '../lib/registry.js';
import { sanitizeText } from '../lib/output.js';

export function adoptAction(project, options = {}) {
    try {
        const entry = adoptProject(project, { name: options.name }, options.registryPath);
        console.log(`Adopted ${sanitizeText(entry.name)} (${entry.id}).`);
        return entry;
    } catch (error) {
        console.error(sanitizeText(error.message));
        process.exitCode = 2;
        return null;
    }
}
