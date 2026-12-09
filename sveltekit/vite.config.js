import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
    plugins: [
        sveltekit({
            compilerOptions: {
                runes: ({ filename }) =>
                    filename.split(/[/\\]/).includes('node_modules')
                        ? undefined
                        : true
            },
            adapter: adapter()
        })
    ],
    server: {
        proxy: {
            '/api': 'http://localhost:3000',
            '/login': 'http://localhost:3000',
            '/logout': 'http://localhost:3000',
            '/auth': 'http://localhost:3000'
        }
    }
});