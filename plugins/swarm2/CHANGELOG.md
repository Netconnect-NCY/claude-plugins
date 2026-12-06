# Changelog

## 0.6.1

- The classic.Stop hook is bounded: one shared transcript read (capture and checkpoint reminders) with a 1.5 s limit on the last few assistant messages, falling back to the event's last assistant message, so sec-default no longer skips it on long sessions.
