import { Chalk } from 'chalk';

export const DESIGN_TOKENS = Object.freeze({
    catnip: '#C3D6AD',
    lavender: '#C4B5E0',
    amber: '#E5BF73',
    rose: '#E59A9A',
    cream: '#E8E4DC',
});

export function resolveDisplayOptions(options = {}) {
    const plain = Boolean(options.plain || process.env.CATNIP_PLAIN === '1');
    const tty = options.isTTY ?? Boolean(process.stdout.isTTY && process.stderr.isTTY);
    const color = !plain && options.color !== false && !process.env.NO_COLOR && tty;
    return { plain, color, tty };
}

export function createTheme(options = {}) {
    const display = resolveDisplayOptions(options);
    const chalk = new Chalk({ level: display.color ? 1 : 0 });
    const colors = display.color
        ? { heading: DESIGN_TOKENS.lavender, metadata: DESIGN_TOKENS.lavender, success: DESIGN_TOKENS.catnip, warning: DESIGN_TOKENS.amber, error: DESIGN_TOKENS.rose, body: DESIGN_TOKENS.cream }
        : { heading: undefined, metadata: undefined, success: undefined, warning: undefined, error: undefined, body: undefined };

    return {
        ...display,
        colors,
        heading: (value) => chalk.bold.hex(DESIGN_TOKENS.lavender)(value),
        success: (value) => chalk.hex(DESIGN_TOKENS.catnip)(value),
        warning: (value) => chalk.hex(DESIGN_TOKENS.amber)(value),
        error: (value) => chalk.hex(DESIGN_TOKENS.rose)(value),
        metadata: (value) => chalk.hex(DESIGN_TOKENS.lavender)(value),
    };
}
