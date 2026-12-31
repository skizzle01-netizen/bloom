# Bloom

A daily tracker and routine app for the phone. Plain HTML, no build step.

- `index.html`: the whole app
- `supabase.js`: the Supabase browser library, version 2.121.0
- `sw.js`: shows notifications
- `supabase/functions/bloom-notify`: sends reminders and request alerts
- `supabase/functions/bloom-calendar`: reads the family calendar and filters it
- `manifest.webmanifest` and the icons: used when the app is added to a home screen

The key in `index.html` is a publishable key and is meant to be public. Database rules decide who can see what.
