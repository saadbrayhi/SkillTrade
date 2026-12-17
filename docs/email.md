# Email and reminders

Set `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `CONTACT_EMAIL`, `NEXT_PUBLIC_APP_URL`, `RATE_LIMIT_SECRET`, and `CRON_SECRET` for a hosted environment. Resend accepts sends from the configured verified From address. Mail subjects normalize line breaks and controls. User values inserted into HTML are escaped. Development can simulate interactive email without a key. The reminder route requires actual delivery configuration before claiming work.

| Event | Behavior |
| --- | --- |
| Application | Creates an owner notification and attempts an immediate email. An unread application notification can receive one delayed reminder. |
| Application decisions and swap updates | Update application or swap state and create the in-app notification in a transaction. Immediate email is attempted after commit. |
| Chat message | Creates the message and recipient notification together. Opening the conversation marks matching incoming messages and their notifications read. Email uses the scheduled unread reminder, avoiding an immediate email for each message. |
| Contact form | Validates and escapes submissions on the server, then emails the configured inbox. PostgreSQL enforces a global, sender and trusted Vercel-IP budget. Outside Vercel, the global and sender budgets still apply. A separate global and trusted Vercel-IP budget protects chat requests. |

## Reminder queue operations

The scheduled endpoint requires the configured bearer credential. The manual global email endpoint is retired. Each run claims up to twelve eligible, unread chat or application notifications with an atomic PostgreSQL update using `FOR UPDATE SKIP LOCKED`. Unread state and claim ownership are checked again immediately before requesting delivery. A read that occurs during the provider request can still race that send.

A ten-minute eligibility delay plus the ten-minute scheduler cadence normally places a reminder on a run between ten and twenty minutes after the event, before backlog and provider delay. A five-minute lease is longer than the 90-second function budget. Expired claims can be recovered. The worker uses the same Resend idempotency key on every attempt, records acceptance separately from read state, and retries transient outcomes with exponential delay. The attempt cap is five. Automatic attempts stop within 23 hours of the first claim to leave a margin inside Resend’s 24-hour deduplication window. The route does not guarantee exactly-once delivery or inbox delivery. An interruption between provider acceptance and recording it can leave a reminder in an uncertain state. [Resend idempotency](https://resend.com/changelog/idempotency-keys)

Only aggregate send, retry, failure and skip counts are returned. Treat a sustained retry backlog, exhausted claims, missing configuration, and provider rejections as operational signals. Check Vercel and Resend logs, and reconcile provider acceptance before replaying a terminal failure. Keep sender, origin and template configuration stable while ambiguous sends are retrying. Provider idempotency can reject a rewritten payload for the same key.

Use a staging database and controlled inboxes to test an unread application, an unread message, and a message read before the job runs. Confirm repeated invocations do not resend accepted reminders. Monitor queue age because each run claims a bounded batch. Immediate decision and swap emails are best-effort after commit. The scheduled retry queue handles unread chat and application reminders. Email sent to an inbox and Supabase flow behavior need live staging verification even when the automated tests pass.
