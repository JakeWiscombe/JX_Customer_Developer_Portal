# JX_Customer_Developer_Portal

## Order system

The Express service connects to the database named in `express/.env` via
`MONGODB_URI` and stores orders in the `orders` collection. It creates the
collection indexes when the service starts. Configure `DISCORD_GUILD_ID`,
`DEVELOPMENT_TEAM_ID`, and `MANAGEMENT_TEAM_ID` there to match the Discord
server and its developer and management roles.

Discord OAuth must allow the `identify` and `guilds.members.read` scopes so the
service can enforce order visibility using each signed-in user's current guild
roles. Users who previously authorized only `identify` need to sign in again.

Orders start with status `open`; when a developer takes one, it is assigned to
their Discord ID and changes to `in_progress`. The order also stores its title,
description, GBP price, exclusivity, creation time, customer Discord ID, and
creator Discord ID.

