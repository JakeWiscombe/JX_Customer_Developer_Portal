# JX_Customer_Developer_Portal

## Application origin

The server uses `ORIGIN` to tell SvelteKit the browser-facing origin, which keeps
form POST origin checks correct behind Hostinger's proxy.

- Local `npm start` defaults to `http://localhost:<PORT>` (`3000` if `PORT` is unset).
- On Hostinger, set `ORIGIN` to the public site origin, for example
  `https://portal.example.com` (scheme and host only, no path). Keep
  `SVELTE_REDIRECT_URI` set to the frontend origin used by Discord OAuth and
  payment return links. If `ORIGIN` is omitted in production, it defaults to
  the origin of `SVELTE_REDIRECT_URI`.

