
const { Readable } = require('node:stream');

// Workaround for Hostinger's LiteSpeed stdin conflict.
Object.defineProperty(process, 'stdin', {
    configurable: true,
    enumerable: true,
    value: Readable.from([])
});

console.log('Hostinger stdin workaround applied');

// Start the combined Express and SvelteKit application.
import('./express/server.js').catch((error) => {
    console.error('Application startup failed:', error);
    process.exit(1);
});
