const { Readable } = require('node:stream');

if (process.env.HOSTINGER_STDIN_WORKAROUND === 'true') {
    Object.defineProperty(process, 'stdin', {
        configurable: true,
        enumerable: true,
        value: Readable.from([])
    });
}

import('./express/server.js').catch((error) => {
    console.error('Application startup failed:', error);
    process.exit(1);
});