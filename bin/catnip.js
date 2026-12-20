#!/usr/bin/env node

import { createProgram, reportFatalError } from '../lib/cli.js';

process.on('uncaughtException', (err) => {
    process.exitCode = reportFatalError('Uncaught Exception', err);
});

process.on('unhandledRejection', (reason) => {
    process.exitCode = reportFatalError('Unhandled Rejection', reason);
});

const program = createProgram();
await program.parseAsync(process.argv);
