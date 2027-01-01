import { confirm } from '@clack/prompts';

import { comparisonSummary } from '../lib/history-summary.js';
import { clearConfirmedHistory, readHistory } from '../lib/history.js';
import { sanitizeText } from '../lib/output.js';
import { resolveProject } from '../lib/registry.js';
import { isInteractiveTerminal } from '../lib/ui/terminal.js';

export async function historyAction(identifier, options = {}, prompts = { confirm }) {
    try {
        if (options.yes && !options.clear) throw new Error('Use --yes only with --clear.');
        if (options.clear && options.yes !== true && !(options.interactive ?? isInteractiveTerminal())) {
            throw new Error('Clearing history requires --yes in non-interactive mode.');
        }
        const project = resolveProject(identifier, options.registryPath);
        const { snapshots, revision } = readHistory(project, options.registryPath);
        const name = sanitizeText(project.name).replaceAll('\n', ' ');
        if (!snapshots.length) {
            console.log(`No recorded visits for ${name}.`);
            return;
        }
        if (options.clear) {
            if (options.yes !== true) {
                const approved = await prompts.confirm({
                    message: `Clear all recorded visits (${snapshots.length}) for ${name} (${sanitizeText(project.path).replaceAll('\n', ' ')})?`,
                    initialValue: false,
                });
                if (approved !== true) {
                    console.log('History kept.');
                    return;
                }
            }
            clearConfirmedHistory(project, revision, options.registryPath);
            console.log(`Cleared history for ${name}.`);
            return;
        }
        console.log(`Project history: ${name} (newest first)`);
        for (let i = snapshots.length - 1; i >= 0; i--) {
            const { recordedAt, counts } = snapshots[i];
            console.log(`${recordedAt} · ${counts.open} open · ${counts.hidden} hidden · ${counts.completed} completed`);
            if (i > 0) console.log(`  ${comparisonSummary(snapshots[i - 1], snapshots[i])}`);
        }
    } catch (error) {
        console.error(sanitizeText(error.message));
        process.exitCode = 2;
    }
}
