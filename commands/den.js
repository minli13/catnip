import { confirm } from '@clack/prompts';
import { isInteractiveTerminal } from '../lib/ui/terminal.js';
import { createReport, renderJson } from '../lib/reports.js';
import { listProjects, removeConfirmedProject, resolveProject, updateProject } from '../lib/registry.js';
import { sanitizeText } from '../lib/output.js';

export function denAction(options = {}) {
    try {
        const projects = listProjects({
            status: options.status,
            tag: options.tag,
            favorite: options.favorite,
            priority: options.priority,
        }, options.registryPath);
        if (options.json) console.log(renderJson(createReport('den', { projects }, [], false)));
        else if (projects.length === 0) console.log('No adopted projects found.');
        else projects.forEach((project) => console.log(`${sanitizeText(project.id)} ${sanitizeText(project.name)} [${project.lifecycle}] ${project.favorite ? '★' : ''}`.trim()));
        return projects;
    } catch (error) {
        console.error(sanitizeText(error.message));
        process.exitCode = 1;
        return [];
    }
}

export function denEditAction(identifier, options = {}) {
    try {
        if (options.favorite && options.unfavorite) throw new Error('Use either --favorite or --unfavorite.');
        const changes = {};
        if (options.name) changes.name = options.name;
        if (options.lifecycle) changes.lifecycle = options.lifecycle;
        if (options.priority) changes.priority = options.priority;
        if (options.tag) changes.tags = Array.isArray(options.tag) ? options.tag : [options.tag];
        if (options.favorite) changes.favorite = true;
        if (options.unfavorite) changes.favorite = false;
        if (Object.keys(changes).length === 0) throw new Error('Provide metadata flags to edit a project.');
        const project = updateProject(identifier, changes, options.registryPath);
        console.log(`Updated ${sanitizeText(project.name)}.`);
        return project;
    } catch (error) {
        console.error(sanitizeText(error.message));
        process.exitCode = 2;
        return null;
    }
}

export async function denForgetAction(identifier, options = {}, prompts = { confirm }) {
    try {
        if (options.yes !== true && !(options.interactive ?? isInteractiveTerminal())) {
            throw new Error('Forgetting a project requires --yes in non-interactive mode.');
        }
        const project = resolveProject(identifier, options.registryPath);
        if (options.yes !== true) {
            const count = project.notes.length;
            const approved = await prompts.confirm({
                message: `Forget ${sanitizeText(project.name)} (${sanitizeText(project.path)})? This removes ${count} ${count === 1 ? 'note' : 'notes'} and saved metadata. Project files stay on disk.`,
                initialValue: false,
            });
            if (approved !== true) {
                console.log('Project kept in library.');
                return null;
            }
        }
        removeConfirmedProject(project, options.registryPath, (warning) => console.error(warning));
        console.log(`Forgot ${sanitizeText(project.name)}. Source files were not changed.`);
        return project;
    } catch (error) {
        console.error(sanitizeText(error.message));
        process.exitCode = 2;
        return null;
    }
}

export function resolveDenProject(identifier, registryPath) {
    return resolveProject(identifier, registryPath);
}
