const CAT = [' /\\_/\\', '   ( o.o )', '    > ^ <'];
const TITLE = 'C A T N I P';
const TITLE_COLUMN = 12;
const TAGLINE_COLUMN = 12;

export const CATNIP_BANNER = `${CAT[0]}${' '.repeat(TITLE_COLUMN - CAT[0].length)}${TITLE}
${CAT[1]}${' '.repeat(TAGLINE_COLUMN - CAT[1].length)}Every project deserves another life.
${CAT[2]}`;

import { terminalWidth, wrapText } from './terminal.js';

export function renderBanner(theme, width = terminalWidth()) {
    const targetWidth = Math.max(1, Number(width) || 1);
    if (targetWidth < CATNIP_BANNER.split('\n')[0].length) {
        const compactTagline = wrapText('Every project deserves another life.', targetWidth);
        return theme.heading(` /\\_/\\\n( o.o )\n > ^ <\nC A T N I P\n${compactTagline}`);
    }

    const tagline = wrapText('Every project deserves another life.', Math.max(1, targetWidth - TAGLINE_COLUMN))
        .replace(/\n/g, `\n${' '.repeat(TAGLINE_COLUMN)}`);

    return theme.heading(`${CAT[0]}${' '.repeat(TITLE_COLUMN - CAT[0].length)}${TITLE}\n${CAT[1]}${' '.repeat(TAGLINE_COLUMN - CAT[1].length)}${tagline}\n${CAT[2]}`);
}
