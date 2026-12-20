const ANSI_PATTERN = /[\u001B\u009B][[\]()#;?]*(?:(?:(?:[a-zA-Z\d]*(?:;[-a-zA-Z\d/#&.:=?%@~_]+)*)?\u0007)|(?:(?:\d{1,4}(?:;\d{0,4})*)?[\dA-PR-TZcf-nq-uy=><~]))/g;
const CONTROL_PATTERN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

export function sanitizeText(value) {
    return String(value ?? '')
        .replace(ANSI_PATTERN, '')
        .replace(/\r\n?/g, '\n')
        .replace(/\t/g, ' ')
        .replace(CONTROL_PATTERN, '');
}
