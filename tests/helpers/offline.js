import assert from 'node:assert/strict';
import dns from 'node:dns';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';

// Install before loading Catnip. Count attempts even if an action catches the error.
const attempts = [];
function block(name) {
    return () => {
        attempts.push(name);
        throw new Error('Unexpected network access in offline tests');
    };
}

// Ink's Yoga dependency loads its embedded WebAssembly from a local data URI.
const fetchData = globalThis.fetch;
globalThis.fetch = (url, options) => {
    if (typeof url === 'string' && url.startsWith('data:application/octet-stream;base64,')) {
        return fetchData(url, options);
    }
    return block('fetch')();
};
net.Socket.prototype.connect = block('socket');
dns.lookup = block('dns.lookup');
dns.promises.lookup = block('dns.promises.lookup');
syncBuiltinESMExports();
process.once('exit', () => assert.deepEqual(attempts, []));
