import { text, confirm, select, isCancel } from '@clack/prompts';
import fs, { read } from 'fs';
import chalk from 'chalk';
import path from 'path';
import os from 'os';

import { readConfig, writeConfig, resetProjectsRoot } from '../lib/config.js';


export async function strayAction(directory, options) {
    let targetDir = "";
    let goDefault = true;

    // no directory, try path in config
    if (!directory) {
        const config = readConfig();
        if (!config) {
            console.log(chalk.red(`No config found.`));
            return;
        };

        // --reset option: reset projects root directory
        if (options.reset) {
            if (config.projectsRoot) {
                const shouldReset = await confirm({
                    message: `Reset projects root directory? (${config.projectsRoot})`,
                })
                if (isCancel(shouldReset)) return;
                if (shouldReset) {
                    resetProjectsRoot();
                    console.log("Projects root directory reset.");
                }
            } else {
                console.log("Projects root directory is empty.");
            }
            return;
        } else {
            // config exists with path saved
            if (config.projectsRoot) {
                // confirm to reuse directory from config
                const useConfig = await confirm({
                    message: `Reuse directory to find stray projects? (${config.projectsRoot})`,
                });
                if (isCancel(useConfig)) return; // user hit Ctrl+C
                if (useConfig) {
                    targetDir = config.projectsRoot;
                    goDefault = false;
                } 
            }
        }
            
        if (goDefault) {
            // default
            const selectedPath = await select({
                message: 'Meow, which directory?',
                options: [
                    { value: 'use current working directory', label: 'Use current working directory as projects root folder' },
                    { value: 'enter a path', label: 'Enter a path as projects root folder' },
                ],
            });
            if (isCancel(selectedPath)) return;

            // use cwd
            if (selectedPath === 'use current working directory') {
                const useCwd = await confirm({
                    message: `Find stray projects in current directory? (${process.cwd()})`,
                });
                if (isCancel(useCwd)) return;
                // use cwd as targetDir
                if (useCwd) {
                    targetDir = `${process.cwd()}`;
                } else {
                    console.log("No path provided. Returning, meow.")
                    return;
                }
            // enter a path
            } else if (selectedPath === "enter a path") {
                const projectsRoot = await text({
                    message: 'Enter projects root folder: ',
                });
                if (isCancel(projectsRoot)) return; // user hit Ctrl+C
                if (projectsRoot) {
                    targetDir = path.resolve(projectsRoot);           
                } else {
                    console.log("No path provided. Returning, meow.")
                    return;
                }
            } 
        }
    }

    // use directory provided
    else if (directory) {
        targetDir = path.resolve(directory);
    }

    // validate the path exists and is a directory
    if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
        console.log(chalk.red(`"${targetDir}" is not a valid directory.`));
        return;
    }

    // raw read for validation checks
    const rawContents = fs.readdirSync(targetDir, { withFileTypes: true });

    // warn if it looks like a single project
    const hasGit = rawContents.some(e => e.name === '.git');
    const hasPackageJson = rawContents.some(e => e.name === 'package.json');

    if (hasGit || hasPackageJson) {
        const proceed = await confirm({
            message: 'This looks like a single project, not a projects folder. Proceed anyway?',
        });
        if (isCancel(proceed)) return;
        if (!proceed) return;
    }

    // filtered to use for display and ranking
    const contents = rawContents
        .filter(e => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules')
        .map(e => e.name);
    if (contents.length === 0) {
        console.log(chalk.red('No project subdirectories found in that folder.'));
        return;
    }

    let sortedContents = null;

    // save targetDir to catniprc.json
    writeConfig({ projectsRoot: targetDir });

    // OPTIONS: rank, unrank
    // --rank option: sort by most neglected
    if (options.rank) {
        console.log("Ranking...");
        sortedContents = contents
            .filter(item => fs.statSync(path.join(targetDir, item)).isDirectory())
            .sort((a, b) => {
                const aTime = fs.statSync(path.join(targetDir, a)).mtime;
                const bTime = fs.statSync(path.join(targetDir, b)).mtime;
                return aTime - bTime;
            })

    }
    // --unrank option: sort by least neglected
    if (options.unrank) {
        console.log("Unranking...");
        sortedContents = contents
            .filter(item => fs.statSync(path.join(targetDir, item)).isDirectory())
            .sort((a, b) => {
                const aTime = fs.statSync(path.join(targetDir, a)).mtime;
                const bTime = fs.statSync(path.join(targetDir, b)).mtime;
                return bTime - aTime;
            })
    }

    // display
    const displayFolder = sortedContents ? sortedContents : contents;
    console.log(chalk.dim(`\nContents of ${targetDir}:`));
    for (const item of displayFolder) {
        console.log(chalk.dim(`  - ${item}`));
        if (displayFolder.indexOf(item) === 10) {
            console.log(chalk.dim(`  ...and more`));
            break;
        };
    }

    // next action
    const action = await select({
        message: 'Inspect a stray project?',
        options: [
            { value: 'inspect', label: 'Rescue a project' },
            { value: 'exit', label: 'Done for now' },
        ],
    });
    if (isCancel(action)) return;

    if (action === "inspect") {

    };

    if (action === "exit") {

    };
}