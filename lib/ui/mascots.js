export const MASCOTS = Object.freeze({
    idle: '( o.o )',
    sleeping: '( -.- ) zZ',
    curious: '( O.O )',
    happy: '( ^.^ )',
    excited: '( ^o^ )',
    confused: '( o_O )',
    sad: '( T.T )',
});

export function mascot(state = 'idle') {
    return MASCOTS[state] ?? MASCOTS.idle;
}

export function resultMascot(count, context = 'search') {
    if (count > 0) return mascot('happy');
    return mascot(context === 'task-list' ? 'happy' : 'curious');
}

export function errorMascot() {
    return mascot('sad');
}

export function completionMascot() {
    return mascot('excited');
}

export function activityMascot(activity) {
    return mascot(activity === 'sleeping' ? 'sleeping' : 'idle');
}
