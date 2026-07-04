import path from "path";
import fs from 'fs';
import os from 'os';

const CONFIG_PATH = path.join(os.homedir(), '.catniprc.json');


export function readConfig() {
    if (!fs.existsSync(CONFIG_PATH)) {
        return false;
    }
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
}

export function writeConfig(data) {
    const current = readConfig();
    fs.writeFileSync(CONFIG_PATH, JSON.stringify({ ...current, ...data }))
}

export function resetProjectsRoot() {
    const data = readConfig();
    delete data.projectsRoot;
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(data, null))
    return data;
}