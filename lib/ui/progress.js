import ora from 'ora';
import { mascot } from './mascots.js';

export function createProgress({
    interactive = false,
    animation = process.env.CATNIP_ANIMATION ?? 'auto',
    oraFactory = ora,
    setIntervalImpl = setInterval,
    clearIntervalImpl = clearInterval,
    frameInterval = 250,
} = {}) {
    const plain = process.env.CATNIP_PLAIN === '1';
    const animate = interactive && !plain && animation !== 'never';
    const progress = interactive
        ? oraFactory(animate ? undefined : { spinner: { interval: 1000, frames: ['.'] } })
        : null;
    const frames = [mascot('curious'), mascot('idle')];
    let timer;
    let message = '';
    let frame = 0;

    function clearAnimation() {
        if (timer !== undefined) {
            clearIntervalImpl(timer);
            timer = undefined;
        }
    }

    function renderFrame() {
        if (!progress) return;
        progress.text = `${frames[frame]} ${message}`;
        frame = (frame + 1) % frames.length;
    }

    return {
        start(nextMessage) {
            clearAnimation();
            message = nextMessage || '';
            frame = 0;
            renderFrame();
            progress?.start();
            if (progress && animate) timer = setIntervalImpl(renderFrame, frameInterval);
        },
        stop(message) {
            clearAnimation();
            progress?.stop(message);
        },
        fail(message) {
            clearAnimation();
            progress?.fail(message);
        },
        cancel(message = 'Scan cancelled.') {
            clearAnimation();
            progress?.stop(message);
        },
    };
}
