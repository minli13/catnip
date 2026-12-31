function normalize(pattern, flag) {
    const value = pattern.replaceAll('\\', '/').replace(/^\.\//, '');
    if (!value.trim() || /^[A-Za-z]:/.test(value) || /[\x00-\x1f\x7f-\x9f]/.test(value) ||
        value.split('/').some((part) => !part || part === '.' || part === '..' ||
            (part.includes('**') && part !== '**'))) {
        const error = new Error(`Invalid --${flag} pattern. Use a project-relative path like "src/**/*.js" without "..". Use ** only as a whole segment.`);
        error.code = 'CATNIP_INVALID_PATTERN';
        throw error;
    }
    return value;
}

// Match ** across path segments and * within a segment. Only the latest
// wildcard needs to expand when a following token fails.
function match(tokens, values, wildcard, equals) {
    let token = 0;
    let index = 0;
    let star = -1;
    let retry = 0;
    while (index < values.length) {
        if (tokens[token] === wildcard) {
            star = token++;
            retry = index;
        } else if (token < tokens.length && equals(tokens[token], values[index])) {
            token++;
            index++;
        } else if (star !== -1) {
            token = star + 1;
            index = ++retry;
        } else {
            return false;
        }
    }
    while (tokens[token] === wildcard) token++;
    return token === tokens.length;
}

function matches(pattern, file) {
    return match(pattern.split('/'), file.split('/'), '**', (part, name) =>
        match([...part], [...name], '*', (character, value) => character === '?' || character === value));
}

export function taskPaths(include, exclude) {
    if (!include.length && !exclude.length) return null;
    const filters = {
        include: include.map((pattern) => normalize(pattern, 'include')),
        exclude: exclude.map((pattern) => normalize(pattern, 'exclude')),
    };
    return {
        filters,
        accepts: (file) => (!filters.include.length || filters.include.some((pattern) => matches(pattern, file))) &&
            !filters.exclude.some((pattern) => matches(pattern, file)),
    };
}
