export function isInteractiveTerminal() {
    return Boolean(process.stdin.isTTY && process.stdout.isTTY && !process.env.CATNIP_PLAIN);
}

export function terminalWidth(fallback = 80) {
    return process.stdout.columns || fallback;
}

export function wrapText(value, width = terminalWidth()) {
    const targetWidth = Math.max(1, Number(width) || 1);
    const words = String(value).split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';

    for (const originalWord of words) {
        let word = originalWord;
        if (line && (line.length + word.length + 1) > targetWidth) {
            lines.push(line);
            line = '';
        }

        while (word.length > targetWidth) {
            if (line) {
                lines.push(line);
                line = '';
            }
            lines.push(word.slice(0, targetWidth));
            word = word.slice(targetWidth);
        }

        if (!word) continue;
        if (!line) {
            line = word;
        } else if ((line.length + word.length + 1) <= targetWidth) {
            line += ` ${word}`;
        } else {
            lines.push(line);
            line = word;
        }
    }

    if (line) lines.push(line);
    return lines.join('\n');
}
