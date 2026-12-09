export const expressApiUrl = (
    process.env.EXPRESS_API_URL ||
    `http://127.0.0.1:${process.env.PORT || 3000}`
).replace(/\/+$/, '');