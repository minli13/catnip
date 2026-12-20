export function isNarrowTerminal(width, threshold = 80) {
    return (Number(width) || threshold) < threshold;
}
