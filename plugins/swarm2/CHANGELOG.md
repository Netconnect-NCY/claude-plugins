# Changelog

## 0.6.2

- The pane's DELIVERY section reads as a delivery log: a one-line 24 h summary (live, skipped, failed, median merge→live, how far
  main is ahead of prod) and per deployment the time, PR, short title, merge→live time, how the change reached main (direct, train,
  human merge), the merges it carried, and skip/failure reasons in plain words; up to 10 rows plus `+N more`. Display only; an
  older server's feed keeps the old rows.

## 0.6.1

- The classic.Stop hook is bounded: one shared transcript read (capture and checkpoint reminders) with a 1.5 s limit on the last few assistant messages, falling back to the event's last assistant message, so sec-default no longer skips it on long sessions.
