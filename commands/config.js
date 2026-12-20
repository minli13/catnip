import { renderJson, createReport } from '../lib/reports.js';
import { readSettings, resetSetting, setSetting } from '../lib/settings.js';
import { sanitizeText } from '../lib/output.js';

export function configAction(options = {}) {
    try {
        const settings = readSettings(options.settingsPath);
        if (options.action === 'get') console.log(JSON.stringify(settings[options.key]));
        else if (options.action === 'set') {
            setSetting(options.key, options.value, options.settingsPath);
            console.log(`Updated ${sanitizeText(options.key)}.`);
        } else if (options.action === 'reset') {
            resetSetting(options.key, options.settingsPath);
            console.log(`Reset ${sanitizeText(options.key)}.`);
        } else if (options.json) console.log(renderJson(createReport('config', { settings }, [], false)));
        else console.log(JSON.stringify(settings, null, 2));
        return settings;
    } catch (error) {
        console.error(sanitizeText(error.message));
        process.exitCode = 2;
        return null;
    }
}
