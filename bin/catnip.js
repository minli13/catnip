#!/usr/bin/env node

import chalk from 'chalk';
import gradient from 'gradient-string';
import chalkAnimation from 'chalk-animation';
import figlet from 'figlet';
import fs from "fs";
import { createSpinner } from 'nanospinner';

import { Command } from 'commander';
import { strayAction } from '../commands/stray.js'
import { huntAction } from '../commands/hunt.js'

process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception:', err);
});

process.on('unhandledRejection', (reason) => {
    console.error('Unhandled Rejection:', reason);
});

const program = new Command();

program
    .name("catnip")
    .description("CLI for catnip things")
    .version("1.0.0");

program
    .command("stray")
    .description("Find abandoned projects")
    .argument("[directory]", "Directory to scan")
    .option("--rank", "Sort by most neglected")
    .option("--unrank", "Sort by least neglected")
    .option("--reset", "Reset projects root directory")
    .action(strayAction);

program
    .command("hunt")
    .description("Hunt for something")
    .action(huntAction);

program.parse(process.argv); 