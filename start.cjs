import('./express/server.js').catch((error) => {
    console.error('Application startup failed:', error);
    process.exit(1);
});