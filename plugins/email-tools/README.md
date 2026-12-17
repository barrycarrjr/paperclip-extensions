# Email Tools (paperclip plugin)

Multi-mailbox email plugin: send via SMTP and receive via IMAP, exposed as
agent tools. Smart provider defaults (Gmail, Office365, Rackspace,
Fastmail, etc.). Per-mailbox `allowedCompanies` isolation; sends and reads
each gated by their own master switch.

## Recent changes

- **v0.24.1**: One stuck request can no longer jam a mailbox. Everything the Email pages and agent tools do on a mailbox goes through one shared connection, one request at a time, with no time limit, so a request that never finished (for example during a burst of "mark read" clicks on a very full inbox) left every later request waiting behind it: each inbox refresh failed with `RPC call "getData" timed out after 30000ms` until the plugin restarted. Each request now has 28 seconds, counted from when it joins the line (the host gives up at 30). A request still running then is abandoned and its connection is cut, so the next request opens a fresh one; a request still waiting in line then is dropped without running, since its caller has already been told it failed. Both report a plain error (`IMAP_ACTION_TIMEOUT`). The snooze wake-up job and the "mark the original answered" step after a send are not waited on by the host, so they get 2 minutes instead. The inbox list also fetches only the first 64 KB of each message to build its preview line, instead of the whole message with attachments, so an inbox full of unread mail with large attachments loads well inside the limit.

- **v0.24.0**: Email snooze. The Email view can hide a message until a chosen time (`email.snooze-message`, given an ISO `until` or `minutes`). The message moves to a `_paperclip/snoozed` folder on the mail server and a row in `email_snoozes` (migration 007) remembers when to return it. The once-a-minute poll job moves due messages back to their original folder and marks them unread; a message the operator already moved or deleted elsewhere is simply dropped from the list, and a snooze that fails five times stops retrying but stays listed (`email.list-snoozes`). `email.unsnooze-message` brings one back immediately. Respects the mailbox's Disallow moving setting.

- **v0.23.3**: Three more ways the triage routine could skip new mail are closed. The triage cursor is now stamped with the moment the run searched (when it called `email_get_triage_cursor`), not when it finished, so mail that arrives during a long run is picked up next time. `email_search` gains `oldestFirst` and `afterUid`, so a run with more than one page of new mail pages forward through all of it instead of keeping only the newest page. The email-triage skill now searches read and unread mail: mail the operator read on another device between runs is still looked at and routed, but never moved, marked, queued or flagged.

- **v0.23.2**: `email_search` with an exact `since` or `before` time (an ISO timestamp, as the triage cursor gives) no longer misses mail that arrived late in the day. IMAP SINCE and BEFORE compare whole days in the server's timezone (Gmail uses Pacific time) while the date was written from UTC, so each evening a cursor search silently skipped everything that arrived after UTC midnight, and the cursor then moved past it for good. Timestamp searches now ask for a day more on each side and keep only messages whose arrival time is in range. Plain `YYYY-MM-DD` searches are unchanged.

- **v0.23.1**: Add durable shared-mailbox routing with sending, deleting and moving excluded from routing permissions. Routing remains disabled until configured.

- **v0.23.0** - Optional shared-mailbox routing inside the existing email-triage skill, off by default. One named router proposes admin-defined destination keys. Read-only verification, a durable cross-company routing ledger, standard host email handoffs, bounded Mail routing review/history, and honest wake/audit outcomes protect retries. Adds strict Message-ID reply selection alongside the existing UID selector. Requires the matching host email-handoff support; no live sending or agent policy is changed.

- **v0.22.1** - Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.22.0** - Address book import and export. Adds batch contact import with duplicate merging (`email.import-contacts` bridge action and `email_import_contacts` agent tool) supporting CSV, vCard (.vcf), and JSON formats.

- **v0.21.0** - Address book and contact management. Adds persistent contacts table
  (`email_contacts`), agent tools `email_search_contacts` and `email_save_contact`,
  and UI bridge endpoints (`email.list-contacts`, `email.save-contact`,
  `email.delete-contact`) with cross-company search support for portfolio-wide
  address book suggestions.

- **v0.20.1** - Reply support for explicit CC and BCC recipients. Both the
  `email_reply` agent tool and the `email.send-reply` bridge action now accept
  optional `cc` and `bcc` recipient lists, preserving existing `replyAll`
  behavior while allowing additional CC/BCC addresses to be included in outbound
  replies.

- **v0.20.0** - The triage review queue moves out of the rules-home issue and
  into the plugin database, next to the sender rules. Until now each triage
  run appended a "Review queue" section (senders it could not place, with its
  note on each) to a Markdown document on a rules-home issue. An issue is a
  unit of work, not a place to keep standing data: on one mailbox that
  document had passed 2,600 lines, nothing could query it, and it never
  learned that a sender had since been given a rule. Adds the
  `email_add_to_review_queue` and `email_list_review_queue` agent tools, the
  `email.list-review-queue` bridge resource, and the
  `email.add-to-review-queue` and `email.dismiss-review-entry` bridge actions
  (the first is also the one-time import path for the old documents).
  Each message is counted once however many runs see it, by Message-ID or,
  for a message without one, by UID; a call that names no messages only sets
  a floor, so repeating it (or an import) adds nothing. A batch is written
  in one statement, so it is stored whole or not at all, and an entry that
  cannot be stored is skipped and reported rather than failing the batch.
  Every entry has a way out: every rule write clears the entries it settles
  (the Auto-triage / Keep / Mute buttons, where `email.set-rule` now returns
  `clearedReviewEntries`, and the rules the poll loop learns from mail
  dragged into `_paperclip/triage` both go through one function, and a test
  fails if a rule is written around it); Dismiss clears an address and its
  domain's whole-domain entry; and an entry with no new mail for the new
  **Review queue expiry (days)** setting (default 30) drops out and is
  pruned. A failed clear never fails the rule. Mail an agent moves into
  `_paperclip/triage` with `email_move` is recorded, and the poll loop no
  longer learns an auto-triage rule from it: in loose mode that turned the
  agent's guess into a rule and cleared the entry it had just queued. New
  migration `004_review_queue.sql` (two tables), additive. No new
  capability.

- **v0.19.1** - Add reviewed Support Desk vendor-email delivery with immutable exact-message consent, current-account checks and durable one-attempt receipts. Uncertain delivery requires inspection; no automatic vendor messages.

- **v0.19.0** - Every message the plugin sends now leaves a copy in the
  mailbox's Sent folder, and a reply or forward marks the message it answered,
  so the replied and forwarded icons show in Outlook and other mail programs.

  SMTP only delivers mail. Keeping a copy is the sending program's job: Gmail
  and Microsoft 365 file one for anything sent through their SMTP servers, but
  Rackspace files nothing, and the plugin never uploaded one. So mail sent from
  Paperclip reached the recipient and left no record in the sender's own
  mailbox; on one Rackspace mailbox the newest message in Sent Items was four
  months old, although mail had been going out from Paperclip all along. All
  four send paths (`email_send`, `email_reply`, `email.send-new`,
  `email.send-reply`) now go through one function that sends, uploads a copy
  marked read, and sets the mark. A test fails if a send path bypasses it.

  The copy goes to the folder the mailbox's own mail programs use. Rackspace
  mailboxes carry both "Sent" and "Sent Items", so with more than one Sent
  folder the one holding the most mail wins, then the server's own `\Sent`
  label, then the usual name. A new optional mailbox setting, **Sent folder**,
  names it outright, and **Test connection** now reports which folder is used
  and why. Gmail and Microsoft 365 are left to file their own copy unless
  **Sent folder** is set. A copy already in the folder (same Message-ID) is
  never uploaded twice.

  Replies set `\Answered` on the original and forwards set `$Forwarded`. A
  forward names its original with the new `forwardOf: { uid, folder, messageId? }`
  on `email.send-new`, or `forward_of_uid` plus `forward_of_folder` (and
  optionally `forward_of_message_id`) on `email_send`. The folder is required
  because a UID only means something inside its own folder, and a Message-ID,
  when known, is checked against the message before it is marked. An
  `email_send` reply with `in_reply_to` marks the original when it is in the
  watched folder and its Message-ID matches exactly (IMAP's header search alone
  matches partial text). A mark is only reported as set once the server shows
  it, and a server that says it cannot keep `$Forwarded` is reported once by
  **Test connection** rather than warned about on every send. The copy uploads
  on a short-lived connection of its own, so a large one cannot hold up the
  mailbox's shared connection and the next send queued behind it.

  None of this can fail a send. Once SMTP has accepted the message, a copy or
  mark that did not happen comes back in the result (`sentCopy` / `original` on
  the bridge actions, `sent_copy` / `original_mark` on the tools, plus a warning
  in the tool's text) and in the plugin log. The follow-ups are only waited for
  until 20 seconds into the call, because the host abandons a plugin call at 30
  seconds and would report an already-sent message as failed, inviting a second
  send. Anything still running then (a large attachment uploading twice, say)
  comes back as `pending` and finishes on its own, with the outcome in the log.
  For the same reason a send that has not started SMTP by 25 seconds refuses
  with `[ESEND_TOO_LATE]` and sends nothing.

  Message rows (`email.list-messages`, `email.search`, `email_search`) and
  fetched messages (`email.fetch-message`, `email_fetch`) now carry `answered`
  and `forwarded`, so the host's Email pages can show the same icons.

- **v0.18.9** — The mailbox listing now carries the address each mailbox sends as.

  The host's compose dialog and reply box show a From line before you send,
  and they need the real address for it. Resolved through the same helper the
  send path uses, so the line cannot show one address while the mail leaves
  as another. A mailbox with no sending address configured reports null, and
  the host shows the mailbox name instead of a blank line.

- **v0.18.8** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.18.7** - Wake-on-mail now fires for mail that arrives over IMAP IDLE, which is most of it. The wake call sat in `runPoll`, the scheduled sweep, but an IDLE notification calls `pollOne` directly, so a message delivered while the IDLE connection was live was fetched and its cursor advanced with no wake requested, and the next scheduled poll then correctly found nothing new. The message was triaged by the sender rules if one matched and otherwise sat in the inbox unannounced: the agent was never told. Moving the call into `pollOne` covers both entry points and keeps it to one wake per fetch. Found by sending a real test message into a watched mailbox and watching the cursor advance while no wake appeared, which is the only way this surfaces: every unit test of the helper passed throughout, because the defect was the call site, not the logic. A source-shape test now pins the call to the shared path.

- **v0.18.6** — A mailbox setting left blank now falls back the way an untouched one does.
  The From address, SMTP username and SMTP host are all optional, and all are
  documented as defaulting to the mailbox's own account. That defaulting only
  held while a field had never been filled in. A field the operator opened and
  then cleared is stored as an empty string, and the empty string was passed
  straight through, so a mailbox with a cleared From address sent with no
  sender address at all. Gmail refuses that with `550 5.0.0 Sender is not
  allowed to send with empty mail_from`, which names nothing the operator
  could connect to the field they had emptied. All three settings now treat
  blank and absent alike, and a required field holding only spaces is reported
  as missing instead of reaching the mail server.

  The same blank address also broke reply-all. Every recipient was checked
  against our own address so we could drop ourselves from the cc list, and
  searching for an empty address matches everyone, so the whole cc list was
  silently emptied rather than shortened by one. When the mailbox address is
  unknown, every recipient is now kept.

- **v0.18.5** - Fix a phantom "new mail" count that made wake-on-mail fire on every poll tick. The cursor search built a UID range of `cursor+1:*`, and RFC 3501 makes `n:*` match the mailbox's newest message even when n is beyond it, so a quiet mailbox returned its newest existing message forever: the poll counted 1 fetched message per tick, the cursor never advanced past it, and v0.18.4's watcher dutifully woke the triage agents every tick all night (483 wakes across three mailboxes; the fourth escaped only because its INBOX was empty). New `enforceUidGt` helper applies the strict greater-than contract to search results; the same fix also stops the triage-folder rule learner from re-reading the newest triage message on every tick. The phantom count predates the watcher and was invisible while `fetched` fed only telemetry and a dispatch mode of 'none'.

- **v0.18.4** - Wake-on-mail. Two new per-mailbox fields, 'Wake an issue when mail needs attention' and 'Issue to wake', make each poll tick that dispatches at least one message (after the auto-triage and mute sender rules run in code) request an assignment wakeup on the configured issue in the mailbox's Ingest company. The triage agent then runs when there is mail needing attention instead of sweeping on a schedule; auto-triaged and muted mail never wakes it. Piggybacks on the existing poll loop, so it adds no IMAP traffic; each dispatched batch produces exactly one wake, with the issue's own long fallback wake as the backstop. Mirrors the help-scout plugin's watch-new-mail feature (its v0.7.4). Adds the `issues.wakeup` capability, so upgrading prompts for one new grant. Ships dark: the watch is off for every mailbox until an operator flips it on.

- **v0.18.3** - Attachment support in both directions. Received attachments were already listed as metadata; the new `email.get-attachment` bridge resource lets the Email pages download the actual file (same 25 MB cap as `email_get_attachment`, same mailbox gating as the other bridge keys). Sending gains an `attachments` parameter, an array of `{ name, mime?, contentBase64 }`, on `email_send`, `email_reply`, `email.send-new` and `email.send-reply`, with multiple files allowed, strict base64 validation and a 25 MB per-file limit. Attachment metadata rows now carry an `inline` flag so UIs can hide signature images and tracking pixels, and the `partId` token is derived deterministically per message (`att-<index>`) instead of preferring the Content-ID header, which could collide.

- **v0.18.2** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.18.1** - Fix the rules panel showing nothing. It listed mailboxes filtered by the company being viewed, but the plugin settings screen is instance-level: opening it from a company that owns no mailbox of its own (a portfolio root, typically) produced an empty list and a message claiming no mailbox was configured, directly below a configuration form listing several. Rules are stored per company, so the panel now asks for each mailbox together with the company its rules belong to, taken from the mailbox ingest company or its single allowed company, and works from anywhere. A mailbox with neither is left out and the reason is stated, since there would be no company to file its rules under. Adds the `email.list-rule-scopes` bridge resource for this; it exposes nothing the configuration form on the same screen does not already show, and the bridge is board-gated.

- **v0.18.0** - A sender rules manager, and validation so a typo cannot become a dead rule. Rules have lived in the database since v0.8.0, but the only way to create one was the Auto-triage / Keep / Mute buttons on a message, which can only ever write that one sender exact address, and there was no way to delete a rule anywhere in the product: `email.delete-rule` existed but nothing called it. Most useful rules are domains or subject matches, so the ones people actually want were unreachable. Adds a `settingsPage` UI slot (the plugin first UI contribution) showing every rule for a mailbox grouped by type, a form that builds any of the three pattern forms with a live preview of what will be stored, and a delete button per rule. It needs no new capability: `settingsPage` requires `instance.settings.register`, which was already declared, so upgrading prompts for nothing. Separately, `email.set-rule` now rejects a pattern that is not a full address, an @domain, or a `subject:` match, and stores the normalized form. Previously it accepted anything, so a mistyped rule was saved and silently matched no mail forever, which is the worst failure available here because the operator believes the noise is handled. The existing message buttons on the Email and Portfolio Email pages surfaced no error at all when a rule write failed; they now report it.

- **v0.17.0** - The triage routine's cursor moved out of Markdown and into plugin state, retiring the last thing the rules-home document was still used for. Until now the "how far did I get last time" timestamp was a `last-run:` line of prose inside a document on a rules-home issue, so every run re-derived its lookback window by reading English, and the operator saw a document that looked like it held rules but held only a cursor and some stale copies left over from the v0.8.0 move to the database. Adds `email_get_triage_cursor` / `email_set_triage_cursor` agent tools and matching `email.get-triage-cursor` / `email.set-triage-cursor` bridge handlers, all company-and-mailbox scoped and access-checked the same way the rule tools are. The 5 minute safety overlap and the 24 hour fallback now live in a tested module (`triage-cursor.ts`) rather than in skill prose, a cursor dated in the future is clamped to now so it can never produce a window that silently matches nothing, and the setter refuses to move the cursor backwards unless forced, so a slow or retried run cannot rewind it. Existing installs need no migration: the first run after upgrading finds no cursor, falls back to 24 hours, and writes a real one at the end. Also removes the dead `email.import-rules` handler, the one-shot v0.8.0 Markdown-to-database importer, which has had no caller for several releases; nothing in the plugin parses that Markdown any more. Note that the `email_triaged` table from `001_init.sql` remains present but inert (unused since v0.14.0): plugin migrations are additive only, so it cannot be dropped.

- **v0.16.22** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.16.21** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.16.20** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.16.19** - Mailbox search for the operator Email view. Until now search existed only as the `email_search` agent tool, so there was no way for a person to search their own mail anywhere in the Paperclip UI. Adds an `email.search` bridge resource that crosses folders (and, when no mailbox is named, every mailbox the calling company may see) and returns one newest-first list. Folder scope is chosen rather than brute-forced: Trash and Junk are excluded unless asked for, INBOX and the mailbox's own poll folder are searched first, the folder count is capped, and anything left out is reported back in `skippedFolders` instead of silently narrowing the result. A message that lives in both INBOX and an archive (normal on Gmail, where All Mail duplicates everything) collapses to a single row keyed on Message-ID, keeping the INBOX copy so the operator gets a location they can act on. A folder that fails to open is reported in `errors` and does not abandon the rest of the search. Results are envelope-only: adding snippets would mean pulling full message bytes from every folder searched. Both `email.search` and the `email_search` tool gained a `text` filter (IMAP TEXT, matching headers and body) so a single search box works without the caller guessing which field a term is in. Requires at least one filter, since an empty query would otherwise walk every folder of every mailbox.

- **v0.16.18** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.16.17** - Stop the IDLE poll storm and reuse resolved mailbox passwords. Each IMAP notification used to fire its own poll, and a poll that auto-triages mail generates more notifications, so a single delivery could queue about fifteen polls for one mailbox inside a millisecond. Notifications now collapse into one poll per burst (plus at most one follow-up if more arrive mid-poll). Separately, every mailbox operation re-resolved the mailbox password through the host, which rate-limits secret resolution; passwords are now reused from an in-memory cache for 60 seconds, shared by the IMAP and SMTP paths and cleared on config change and shutdown, so rotation is still honoured. Tests cover the collapsing behaviour, the reuse window, and per-mailbox lock serialization.

- **v0.16.16** — Fix worker crash on dropped IMAP connections. The persistent pooled connections (added in v0.16.14) had no 'error' listener, so an async socket failure ("Socket timeout", ECONNRESET) on an idle connection crashed the whole worker process — every mailbox then returned 502 in Portfolio Email until the host restarted the worker. openConnection now attaches an error listener to every client (pool, poll, and IDLE paths), logging the failure instead; the pool's existing `usable` check reconnects on next use.

- **v0.16.15** — Persistent per-mailbox IMAP connection pool (fixes Gmail 502s on rapid UI actions). All bridge actions (mark-read, mark-unread, move, delete, list, fetch) and agent tools now share one persistent connection per mailbox via an async serialization queue instead of opening a fresh connection per request.

- **v0.16.14** — Persistent per-mailbox IMAP connection pool. All UI bridge actions (mark-read, mark-unread, move, delete, list, fetch) and agent tools now share one persistent connection per mailbox with an async serialization queue instead of opening a fresh connection per request. Eliminates the Gmail connection-rate-limit 502s that occurred when clicking several actions in rapid succession.

- **v0.16.13** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.16.12** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.16.11** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.16.10** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.16.9** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.16.8** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.16.7** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.16.6** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.16.5** — `email.list-messages` now returns populated `snippet` strings (previously always empty). `fetchHeaders` gained an opt-in `withSnippets` option that adds `source` to the IMAP fetch and runs `simpleParser` per message — single batched round trip but pulls full message bytes. Trade-off: list calls are a bit heavier but the inbox-row hover preview can finally render the body. Agent-tool `email_search` is unchanged (still empty snippets to keep agent calls cheap).

- **v0.16.4** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.16.3** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.16.2** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.16.1** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.16.0** — New `mute` sender rule type, joining `auto-triage` and `keep-always`. Muted senders stay in INBOX but are marked read on arrival by the poll loop (no folder move, no dispatch, no triage-agent run). `email.set-rule` accepts `ruleType: 'mute'` and runs a one-shot sweep of existing unread INBOX backlog from the sender (`applyMuteRuleToInbox` in `poll.ts`); response includes `sweptCount`. `email.list-rules` now returns a third bucket `mute: string[]` alongside `autoTriage` and `keepAlways`. Telemetry: new `poll-muted` event with mailbox + count. UI surfaces (Portfolio Brief, Morning Brief, Unified Inbox) gain a `Keep · mute` button next to the existing `Keep · read` / `Keep · unread` siblings.

- **v0.15.3** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.15.2** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.15.1** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.15.0** — New `email.delete-message` bridge action: moves a message to the mailbox's Trash folder (Outlook-style soft-delete; recoverable until the provider's retention window empties Trash). Auto-detects the Trash folder via IMAP SPECIAL-USE `\Trash`, falling back to common path names (`Trash`, `[Gmail]/Trash`, `Deleted Items`, `Deleted Messages`, `INBOX.Trash`). Marks read before moving. Respects `disallowMove`. Helper `findTrashFolder` added to `imap.ts`.

- **v0.14.0** — Cleanup: removed the dead `email.record-triage` bridge handler. It was an audit-style write to the legacy `email_triaged` table — back when the Email view used the DB to filter the message list. After we switched the view to mirror Outlook's unread INBOX directly (v0.7.0 era), nothing read or wrote the table anymore. The `email_triaged` table itself remains in the schema (plugin migrations can't DROP in Phase 1) but is now fully inert. Sender rules continue to live in `email_sender_rules` — that's the active table.

- **v0.13.0** — On-rule-creation backlog sweep. When `email.set-rule` is called with `ruleType=auto-triage`, the worker now also scans the mailbox's INBOX for unread messages whose From matches the pattern (exact email or `@domain`) and moves them to `_paperclip/triage`. Closes the gap between v0.12.0 (which only catches new arrivals) and the case where the rule is added after the matching mail already landed. Response now includes `sweptCount` so the UI can surface "moved N existing messages." Respects `disallowMove`. Best-effort: rule write succeeds even if the sweep fails.

- **v0.12.0** — Real-time auto-triage on arrival. The `poll-mailboxes` job now applies `auto-triage` sender rules to incoming mail directly: when a new INBOX message's From address matches a rule, the message is marked read and moved to `_paperclip/triage` before any event/issue dispatch fires. This closes the "rule already exists, new email from that sender still landed in INBOX" gap — previously the operator had to wait for the next email-triage routine run. Respects `disallowMove`. Falls through to normal dispatch on move failure. Telemetry: `poll-auto-triaged` event with mailbox + count.

- **v0.11.0** — New `email.mark-unread` bridge action (mirror of `email.mark-read`). Lets the Email view flip an already-read message back to unread so it reappears in the unread INBOX view — useful when a previous handoff / triage was a mistake.

- **v0.10.0** — Triage-folder watcher: the `poll-mailboxes` job now also scans each mailbox's `_paperclip/triage` folder for messages that appeared since the last scan and INSERTs auto-triage rules for the senders found. This means the operator can train rules from any IMAP client (Outlook, Mail.app, mobile) just by moving messages into the triage folder — Paperclip sees the move on its next poll and writes the rule automatically. Per-mailbox cursor stored in plugin state under `<mailboxKey>:triage-cursor`. First run / UIDVALIDITY change seeds the cursor at the current max UID so we don't bulk-rule from years of historical triage history. Rule scoped to `mailbox.ingestCompanyId` (consistent with existing dispatch behavior). Skipped if `ingestCompanyId` isn't set.

- **v0.9.0** — New agent tool `email_list_rules` returns sender rules from the DB (`{ autoTriage: string[], keepAlways: string[] }`). The email-triage skill (paperclip-extensions/skills/email-triage/SKILL.md) is updated to call this tool instead of parsing Auto-triage / Keep-always sections from the Markdown rules-home doc. The Markdown's rule sections are now deprecated read-only history; the skill only writes the Review queue section going forward. UI views (Email, MorningBrief, UnifiedInbox, PortfolioBrief) already write rules via `email.set-rule` to the same DB so both halves of the loop stay consistent.

- **v0.8.0** — Sender rules now live in a DB table instead of a Markdown rules doc. New migration `002_sender_rules.sql` creates `email_sender_rules` (company_id, mailbox_key, sender_pattern, rule_type ∈ {auto-triage, keep-always}) with UNIQUE on (company_id, mailbox_key, sender_pattern). New bridge handlers: `email.list-rules`, `email.set-rule` (upsert), `email.delete-rule`. The Email view writes rules to the DB (and still updates the Markdown doc for backward compat with the existing triage routines). Routine migration to read from DB is the next step.

- **v0.7.0** — PostgreSQL database namespace (`plugin_email_tools_7cbee3fdf3`). New `migrations/001_init.sql` creates `email_triaged` table tracking per-UID triage decisions (keep-always, dismiss, auto-triage, move) so the Email view survives page refreshes without touching IMAP read flags. `email.list-messages` now filters triaged UIDs from results and returns `uidValidity`. New bridge actions: `email.record-triage` (INSERT into `email_triaged`), `email.send-reply` (SMTP reply with threading headers, equivalent to `email_reply` tool), `email.send-new` (SMTP send, equivalent to `email_send` tool). Both send actions require `allowSend = true`. Capabilities added: `database.namespace.migrate`, `database.namespace.read`, `database.namespace.write`.

- **v0.6.0** — Adds UI bridge handlers for the new Paperclip Email view. New `ctx.data.register` handlers: `email.list-mailboxes` (returns mailboxes visible to a company), `email.list-messages` (IMAP search returning headers), `email.fetch-message` (full parsed body), `email.list-folders` (IMAP LIST). New `ctx.actions.register` handlers: `email.move-message` (marks read + moves, respects `disallowMove`), `email.mark-read`. These are called by the Email page in the main UI via the plugin bridge API (`POST /api/plugins/:pluginId/data/:key` and `actions/:key`) — no agent/run context required. A new `listFolders` helper was added to `imap.ts`.

- **v0.5.4** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.5.3** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.5.2** — Patch bump alongside the cross-plugin release. No functional changes; ensures the Plugin Manager surfaces the update so installed copies stay current with the registry.

- **v0.5.1** — `email_move` now verifies the message actually moved into
  the destination folder before reporting success.
- **v0.5.0** — minor bump to align with the cross-plugin release.
- **v0.4.0** — turned the previously send-only plugin into a full inbox
  companion. Adds `email_search`, `email_fetch`, `email_get_attachment`,
  `email_thread`, `email_mark_read`, `email_mark_unread`, `email_move`,
  `email_reply`. Per-mailbox IMAP polling + IDLE for sub-minute push.
  Per-mailbox dispatch (`onReceive.mode = none | event | issue`); issue
  mode files an issue under the mailbox's `ingestCompanyId`. Bulk ops
  accept `uid: number | number[]`. `setupInstructions` rendered as a Setup
  tab on the plugin's settings page (canonical install walkthrough).
- **v0.3.0** — per-mailbox `allowedCompanies` enforcement; `name` field
  per mailbox; env-file fallback removed (every mailbox must live in
  plugin config now). See "Migrating from v0.2.0" below.

## Install

```bash
cd %USERPROFILE%\paperclip-extensions\plugins\email-tools
pnpm install
pnpm build

# Then from your paperclip checkout:
cd %USERPROFILE%\paperclip
pnpm --filter paperclipai exec tsx src/index.ts plugin install --local %USERPROFILE%\paperclip-extensions\plugins\email-tools
```

The plugin worker reloads automatically when the install finishes (and
again whenever its instance config is saved). No manual paperclip restart
needed.

> Don't use `npx paperclipai` — that fetches the published package, which
> won't have your fork's changes. Always run the CLI through pnpm from the
> paperclip workspace.

## Configure

> **Install + setup walkthrough** lives in-app: open the plugin settings page
> and follow the **Setup** tab. This README is the capability reference.

For each mailbox you want this plugin to send from:

### 1. Store the password as a paperclip secret

1. Open `<COMPANY-PREFIX>/company/settings/secrets` in the paperclip UI
   (any company is fine; secrets are looked up by UUID).
2. Click **+ Create secret**.
3. Name it descriptively (e.g. `IMAP_PERSONAL_PASS`).
4. Provider: `Local encrypted` (the default).
5. Value: the actual password (Gmail app password, Office365 SMTP password,
   etc.). Save.
6. Copy the secret's UUID — visible in the secrets list, or via
   `GET /api/companies/<companyId>/secrets`.

### 2. Bind the mailbox in the plugin config

Open `/instance/settings/plugins/email-tools`. Click **+ Add item** under
Mailboxes. Fill in:

| Field | Example | Notes |
|---|---|---|
| `Display name` | `Personal Mailbox` | Free-form label shown on this settings page. You can rename it later without breaking anything. |
| `Identifier` | `personal` | Short stable ID agents pass as the `mailbox` parameter. Lowercase, no spaces. **Don't change after skills start using it.** |
| `Allowed companies` | `["company-uuid-1"]` or `["*"]` | Which companies can use this mailbox. Empty = unusable. |
| `IMAP host` | `imap.gmail.com` | SMTP host auto-derives unless overridden |
| `Username (email address)` | `you@gmail.com` | The full email address |
| `Password` | (paste secret UUID from step 1) | Stored encrypted via the secrets store |
| `SMTP host` / `SMTP port` / `TLS on connect` / `SMTP username` / `From address` | (optional) | Only set if the provider deviates from defaults |

Find company UUIDs via `GET /api/companies` or the company list URL.

### 3. Flip the master switch

| Field | Value |
|---|---|
| `allowSend` | `true` |

Save. The worker auto-restarts and the new config takes effect on the
next `email_send` call.

## Wake-on-mail watcher

Instead of the mailbox triage agent sweeping on a routine schedule, the
plugin can wake the agent only when mail actually needs attention.

Per mailbox, on the Configuration tab:

- **Wake an issue when mail needs attention** - turns the watch on. Only
  meaningful when 'Enable receive' is on for the mailbox.
- **Issue to wake** - UUID of the issue the triage routine lives on. It
  must have an assigned agent and must not be closed or blocked by other
  issues, or the wakeup request is refused by the host. The wakeup is
  requested in the mailbox's Ingest company.

How it decides: the existing poll loop already fetches new messages and
applies the sender rules in code, so a poll tick's dispatched count is
exactly "mail that needs attention". Auto-triaged noise and muted
senders never wake the agent. When the count is above zero, the plugin
requests one assignment wakeup; because the poll cursor advances with
the fetch, each batch wakes exactly once.

What the agent does at the end of a woken run lives in the email-triage
skill, not in the issue: finish the triage cycle, keep exactly one long
fallback wake pending (for example 60 minutes), and end the run. The
fallback bounds the delay if a wake lands while the agent is unavailable,
and it satisfies hosts whose liveness recovery re-wakes an idle
in_progress issue that has nothing scheduled (Paperclip does, every 30
seconds). Parking the issue as "blocked" while idle keeps that scan away
entirely; wakeups still reach a blocked issue as long as no other issue
blocks it. The issue description then only needs to name the mailbox and
the skill.

## Triage review queue

Senders the triage routine could not place, waiting for the operator to
give them a rule or dismiss them. Stored per company and mailbox in
`email_review_queue`, next to the sender rules.

- `email_add_to_review_queue` (agent tool): `{ mailbox, entries: [{ sender,
  messages?, messageIds?, count?, displayName?, subject?, note?,
  suggestedRule?, lastSeenAt?, firstSeenAt? }] }`. `sender` is a full
  address or an @domain; a From header is reduced to its address. Pass
  `messages` as `email_search` returns them (`{ messageId, uid }`): runs see
  the same unread mail again (the window overlaps the last run, and without
  the IMAP WITHIN extension a search by date returns the whole day), and the
  queue counts each message once, by Message-ID or, when it is null, by
  UID. `count` is only for callers that cannot name the messages: it sets a
  floor that repeating the call cannot raise. A sender already queued is
  updated; a sender a rule already covers is not queued and comes back
  under `alreadyRuled`; an entry that cannot be stored (an address no rule
  could match, a bad field, or a last-seen date past the expiry) comes back
  under `skipped` with the reason. The rest are written in one statement.
- `email_list_review_queue` (agent tool): `{ mailbox, limit? }`, noisiest
  first, answering `{ entries, total }`.
- `email.list-review-queue` (bridge resource) and
  `email.add-to-review-queue` (bridge action) are the operator-side twins.
- `email.dismiss-review-entry` (bridge action): `{ companyId, mailbox,
  sender }`, for a sender dealt with without a rule. It clears the address
  and its domain's whole-domain entry (an @domain clears the domain entry
  and every address in it), and answers `cleared: 0` for a sender that
  could never have been queued.

An entry leaves the queue when any rule covers its sender (the exact
address, or its @domain), however the rule was made; when it is
dismissed; or when its sender sends nothing new for **Review queue expiry
(days)** (default 30), after which it drops out of listings and the next
write prunes it. This is a different list from the "awaiting your call"
rows on the Morning Brief, which are worked out live from unread mail:
mail the routine moved, or that someone read elsewhere, drops off that
list, while the routine's view that the sender deserves a rule stays here
until someone decides or the sender goes quiet.

The poll loop still learns an auto-triage rule from mail the operator
drags into `_paperclip/triage`, but not from mail an agent moved there with
`email_move`: those moves are recorded (`email_agent_triage_moves`, kept a
fortnight) and skipped.

To lift the entries out of an old rules-home document once, send them to
`email.add-to-review-queue` (board access), then retire the document.
Running the same import twice changes nothing.

## Shared-mailbox routing activation

Routing ships **off**. After both the host and plugin changes are installed:

1. Configure approval-based sending for every agent in every company and
   remove agent overrides that allow sending without approval. Verify the
   effective policies yourself. Leave routing off if this is not satisfied.
2. Approve the plugin's new `issues.read`, `agents.read`, `projects.read` and
   `activity.log.write` capabilities. Existing create/wakeup capabilities
   remain required. Install the matching host support for Email Tools
   `email_handoff` origins before testing activation.
3. In Configuration, choose the mailbox's Ingest company and one named
   router agent in that company. Keep that company in Allowed companies.
   Set on-receive mode to `none` or `event`, never `issue` with routing.
4. Under Mail routing add destinations: unique key, label, description,
   company, project and assigned agent. Disabled destinations are not usable.
   Only an instance admin can edit this instance configuration.
5. Before activation, deliberately choose the router agent's **Change knowledge
   base** action policy. An unset agent policy inherits the company default;
   if that is also unset it falls back to **Ask first**. Under Ask first every route proposal,
   including review-mode and unsure proposals, is held as a board approval
   draft before the worker runs or any ledger entry exists. Mode `auto` is
   still approval-by-approval under Ask first. An unapproved draft never
   reaches Mail routing; later runs can draft the same unread mail again,
   especially when the reason changes. The operator may choose **Go ahead**
   for this category after reviewing that authority; this plugin never grants
   it or changes sending permissions. Routing and sending remain separate decisions.
6. After personally verifying step 1, tick **Sending needs approval for
   every agent**, set routing to `review`, and save. The tick is an operator
   acknowledgment, not a policy check or an agent-tool restriction.
7. Keep using the existing email-triage routine in the ingest company,
   assigned to the named router. Review suggestions on this plugin's
   **Mail routing** panel under the source company. Route or dismiss them.
8. Once suggestions are reliable, set mode to `auto`. Ambiguous mail,
   unusable Message-IDs, unavailable destinations and rate-limited messages
   still wait. Setting mode back to `off` stops routing and follow-up repair;
   existing issues remain with their assigned agents.

`allowedCompanies` controls mailbox tool access, not destinations. Optionally
narrow it to the ingest company after checking other workflows. Destination
agents then cannot use that mailbox's reply/attachment tools without being
allowed explicitly. Routing does not change `allowSend`, agent permissions,
live approval policies or the host prohibition on HQ cross-company writes.
It does not isolate other tools already available to the clerk.

### Tool and review contract

- `email_list_route_destinations { mailbox }`: read-only, available only to
  the named clerk when configured. Returns `{ mode, destinations }`, with
  keys, labels and descriptions only. Unconfigured/off returns no targets.
- `email_route_message { mailbox, folder?, uid, uidValidity, messageId,
  confidence, destination?, candidates?, reason }`: a write in the
  `change_knowledge_base` approval category. UID and UIDVALIDITY come from
  the current `email_search`. `messageId` is the exact `messageId` of that
  current search item, or null. Never use `email_fetch` for this selector:
  it normalizes malformed IDs. Do not normalize the caller's search value;
  confidence is `sure` or `unsure`; candidates contain at most three enabled
  keys; the operator note is capped at 300 characters. No caller-supplied
  company, project, agent, title, body or credentials are accepted.
- Outcomes are `routed`, `waiting`, `already_routed`, `already_waiting`,
  `dismissed_earlier`, `handled_manually` or `in_progress`, plus entry ID, configured destination,
  issue identity when known, note, frozen decision and wake/audit states.
  A host result saying queued for human approval is also terminal for that
  message in the current run: no move, mark, sender queue or retry. This
  draft is separate from the worker outcomes above.
  Unknown keys and unauthorized calls fail before reading IMAP.
- `email_list_review_queue` keeps its sender response and adds
  `routing: { waiting, total, followups }` for the named router. These mail-level
  entries do not disappear when a sender rule is written. `email_search`
  adds `routingStatus` to known items for that router, protecting them from
  loose noise moves even during bulk cleanup. The shared skill skips all
  routing proposals during bulk cleanup and flags waiting mail through its
  existing run report and mailbox status memory, including handoffs needing
  follow-ups. It sends no notification.
- `email.list-routing` data and `email.resolve-routing-entry` action back
  the Mail routing panel. Both require the host-authenticated instance admin
  and the source-company scope. Parameters cannot grant admin authority.
  Lists contain at most 25 rows per page with waiting/follow-up counts, minimal mail
  metadata and bounded history navigation. Sender rules remain unchanged.

Routing opens IMAP read-only and fetches headers, MIME metadata and at most
24 KB of a plain-text part with BODY.PEEK. It downloads no attachment bytes.
Issue descriptions use the existing shared builder: bounded headers, up to
16,000 body characters and at most 30 attachment names/types/sizes. HTML-only
messages carry a note to read the original. Only re-read mailbox content is
copied into the destination issue; the classifier's note stays in review.
Missing, mismatched or reset message identity never creates an issue.
Security/sign-in/phishing/payment-detail mail stays for the operator; the
skill enforces this classification rule and code adds a conservative keyword
check. This is not a complete phishing detector.

### Duplicate protection and recovery

Migration `006_routing.sql` retains the sender address, subject (up to 200
characters), free-form classifier note (up to 300 characters, which may quote
mail content), Message-ID and routing identity indefinitely, including terminal
rows. Message bodies and attachment bytes are not stored in this ledger, but
the subject and note can contain mail content. Its unique mailbox/message
identity survives schedules, moved/deleted mail and closed/deleted issues.
Usable Message-ID is required for a handoff; missing/invalid IDs use
UIDVALIDITY/folder/UID only for a waiting entry. This includes bare IDs and
IDs with trailing comments when the proposal exactly matches that same UID's
bounded server-fetched raw header. Parser-added brackets never make an invalid
header eligible for routing; arbitrary normalized caller IDs are refused. Never rename or repoint a
mailbox key to bypass an old routing decision. Source-company and mailbox
account changes are refused for recorded identities. An additional unique
account-binding/message key blocks the same account from being retried under
a renamed mailbox alias. Different server aliases or a replaced account
cannot be proven equivalent automatically, so keep mailbox keys stable.

A compare-and-set claim expires after two minutes, but expiration does not
mean the old worker stopped. A second compare-and-set permanently freezes
the intended destination before the host create call. A slow old call cannot
change that decision after takeover. Recovery only looks for the same host
handoff, including closed history; it never makes a second create call after
an uncertain outcome. If no issue can be found, the entry stays waiting and
cannot be redirected. In the source company's Mail routing panel, an instance
admin can use Reconcile handoff to look for the original issue, or Close as
handled manually after checking existing work. Confirm manual close clears
review only. It creates, cancels and deletes nothing; an unknown handoff may
already exist or still complete. The permanent identity tombstone prevents
another route, and a late known issue is recorded without reopening review
or requesting follow-up effects. This also covers a crash just before create.
Only the exact legacy host origin rejection, returned before any host write,
releases the attempt flag: upgrade the host, then use Route to destination.
Other refusals and unknown errors never authorize another create.

Changing port, TLS or sign-in method does not change the account binding,
which uses case-insensitive IMAP host and account username. A genuinely changed
account still cannot route a recorded identity. Manual close works even while
routing is off, the binding changed, or the connection was removed: select
its recorded entries in the source company's Mail routing panel. The selector
shows 100 recorded mailbox keys per page with waiting entries, pending
follow-ups or unknown outcomes needing verification. Use More recorded
mailboxes and Previous recorded mailboxes to browse them without closing
anything. Both mailbox and row navigation stop at offset 10,000. No mail connection is needed.
Recorded keys are exact, including letter case. After a key rename, the old
scope is unavailable for Route and Dismiss; manual close and follow-up checking
still use its stored identity. Restore the exact key to resume routing there.
If a proposed or selected destination is removed or disabled, the panel asks
you to choose an enabled destination explicitly before routing.

The host atomically creates/replays the destination issue, email handoff and
destination audit. The plugin records the canonical origin and issue before
requesting a wake with a stable ledger key. A lost wake response stays
`requested_unknown`; a keyed replay returning queued false becomes
`requested_or_duplicate_verify`, not a refusal. A concurrent replay cannot
overwrite that uncertainty with an initial-refusal label. Check the destination issue's
run history to verify it. An initial queued-false response is stored as
`refused`, meaning not newly queued; the host may also combine or defer work.
Verify destination run history rather than assuming the wake will not run.
Follow-up failures return the durable handoff and its actual
wake/audit states, with a fixed safe diagnostic when available. They do not
turn the recorded handoff into a failed route. Each triage report keeps a
count of routed entries needing follow-ups. An authenticated instance admin
can select one and use **Retry follow-ups** in Mail routing. This retries only
pending/unknown wakes with the same stable key and definitely pending source
audits, after checking current config, source access, account, credentials
and destination eligibility. It never creates or reopens an issue and never
replays an unknown source audit. A worker restart before follow-ups leaves
the durable row reachable by this action. There is no autonomous retry loop.
Retry cannot repair completed, cancelled, backlog, deleted or blocked destination
issues, a replaced router, a changed destination or a terminated agent; disabled
access and changed accounts can also prevent it. After checking manually, an
instance admin can use **Mark follow-ups checked** on any routed row. This
removes follow-up alerts, does not prove delivery or cancel work. It records the
operator and time without changing issue, handoff, wake or source-audit facts;
an unknown audit stays unknown. No mail read, connection, create, reopen, wake
or audit is performed by this decision. It works with routing off, removed
configuration, replaced clerks and unavailable destinations. No new follow-up
claims or retries can start afterwards. Work already requested may still
complete and record its facts; the acknowledgement cannot cancel or undo it.
Checked rows leave run-report follow-up counts and stored-mailbox discovery;
their permanent identity and history remain, including for current mailboxes.
Missing/deleted mail is not re-read on terminal replay
or uncertain-outcome reconciliation. Recovery uses the exact canonical source
in the frozen company and refuses ambiguous results. The public SDK does not
expose the installed plugin ID, so the plugin learns it only from a confirmed
self handoff response and stores it in plugin-scoped state. If the first-ever
response is lost, recovery waits until another confirmed handoff establishes
that identity, or the operator reconciles it. It never guesses an ID from
another provider's issue. Automatic reservations are capped at 25 per mailbox per UTC
hour, including failed reservations. Unstarted waiting items can be routed
or dismissed by an admin. There are no network calls under database locks.

The current public SDK forwards issue provenance and wake idempotency, but
does **not** forward activity-log idempotency keys. Source-company audit
therefore takes one permanent claim: a failed/lost audit response is shown
as `unknown` and never blindly retried. Pending source audits can be repaired
on replay; unknown ones require operator verification. The destination audit
is still atomic in the matching host. No mail subject/body/Message-ID or
credential is included in the new source-audit metadata. Ledger tombstones
remain indefinitely to preserve identity; storage grows with handled mail,
while row sizes and list memory are bounded.

Email page hold badges are company-scoped. Routing leaves mail unread, so the
source company's Email page and Portfolio Brief can still show it as unhandled;
the handoff badge appears when viewing it from the destination company.

Migration 006 is unreleased. These changes do not upgrade an earlier
pre-release ledger or its recorded migration checksum. Use fresh synthetic
fixtures; any previously applied development build needs explicit migration
planning before adoption, never an assumed live conversion.

### Message-ID replies

`email_reply` accepts exactly one of `uid` or `messageId`, plus `mailbox` and
`body`. Existing UID replies keep their configured default folder. Message-ID
replies also default to the configured poll folder (or `INBOX`), resolve an actual current UID in that folder,
and verify the exact header and UIDVALIDITY before sending. Missing, ambiguous,
substring-only or changed identities fail without SMTP. If mail moved, locate
it and pass its actual folder; do not reuse a cached UID after a reset.
Mailbox company access, the sending switch, outbound approvals, SMTP delivery
results and sent-copy/answered follow-ups retain their existing behavior.
The host only treats confirmed SMTP acceptance as sent, not a lookup success.

## Migrating from v0.2.0

If your v0.2.0 setup used the env file (`%USERPROFILE%\.paperclip\instances\default\email-tools.env`),
you have to migrate to plugin config:

1. For each mailbox in the env file:
   - Create a secret in the paperclip secrets UI containing the value of
     `IMAP_<KEY>_PASS`.
   - On `/instance/settings/plugins/email-tools`, add a Mailbox row with
     the host/user from the env file, and the new secret UUID as the password.
   - Set Display name, Identifier, and Allowed companies per the table above.
2. Delete the env file (it's no longer read).
3. Save the plugin config and confirm the worker logs
   `email-tools: ready. Mailboxes — ...` with no orphan warning.

The worker logs `email-tools: N mailbox(es) have no allowedCompanies and
will reject every call. Backfill...` at startup if any mailbox is missing
its company list — use that as your migration TODO list.

## Tool

`email_send`:

| Param | Type | Required | Notes |
|---|---|---|---|
| `mailbox` | string | yes | The mailbox Identifier from plugin config. Calling company must be in that mailbox's Allowed companies. |
| `to` | string \| string[] | yes | RFC 5322 names allowed |
| `cc` | string \| string[] | no | |
| `bcc` | string \| string[] | no | |
| `subject` | string | yes | |
| `body` | string | yes | Plain text. Required even if `body_html` is set. |
| `body_html` | string | no | HTML alternative |
| `in_reply_to` | string | no | Message-ID being replied to. The original is marked answered when it is in the mailbox's poll folder. |
| `references` | string[] | no | Older Message-IDs in the thread |
| `reply_to` | string | no | Reply-To header override |
| `forward_of_uid` | number | no | When forwarding a message from the mailbox: its UID. Marked `$Forwarded` after sending. |
| `forward_of_folder` | string | with `forward_of_uid` | Folder the forwarded message is in. Required, because a UID only identifies a message within its own folder. |
| `forward_of_message_id` | string | no | Message-ID of the forwarded message. When given, the message at that UID is only marked if its Message-ID matches. |

Every send, from any tool or bridge action, saves a copy to the mailbox's Sent
folder (see **v0.19.0** above for how the folder is chosen), except on Gmail and
Microsoft 365, which keep their own copy unless the mailbox's **Sent folder**
setting is filled in. `email_reply` and `email.send-reply` mark the original
`\Answered`.

`email_search`:

| Param | Type | Required | Notes |
|---|---|---|---|
| `mailbox` | string | yes | The mailbox Identifier from plugin config. Calling company must be in that mailbox's Allowed companies. |
| `folder` | string | no | Defaults to the mailbox's poll folder (INBOX if unset). |
| `text` | string | no | Free text matched against headers and body (IMAP TEXT). Use when you do not know which field holds the term. Slowest filter. |
| `from` | string | no | Substring of the From: header |
| `to` | string | no | Substring of the To: header |
| `subject` | string | no | Substring of the Subject: header |
| `since` / `before` | string | no | ISO date or `YYYY-MM-DD` |
| `unseen` | boolean | no | Unread only |
| `limit` | number | no | Default 50, max 200 |

Returns headers and no bodies. Use `email_fetch` for a full message.

### Searching from the UI

The operator Email view calls the `email.search` bridge resource, which takes
the same filters plus `includeTrash`, and differs in scope: omit `mailbox` and
it searches every mailbox the calling company is allowed to see, and omit
`folder` and it searches across folders rather than one. It answers with
`{ results, truncated, searchedMailboxes, skippedFolders, errors }`.

Two things are worth knowing about the scope it picks. Trash and Junk are left
out unless `includeTrash` is set, and the number of folders per mailbox is
capped, so a very large account is not guaranteed to be searched exhaustively.
Anything left out is listed in `skippedFolders`, and a folder that could not be
opened lands in `errors`, so the caller can tell the difference between "no
matches" and "not looked at".

### Example invocation

```http
POST /api/plugins/tools/execute
{
  "tool": "email-tools.email_send",
  "params": {
    "mailbox": "personal",
    "to": "you@example.com",
    "subject": "Hello",
    "body": "Plain-text body."
  },
  "runContext": {
    "agentId": "...",
    "runId": "...",
    "companyId": "<must-be-in-mailbox-allowedCompanies>",
    "projectId": "..."
  }
}
```

Returns Message-ID + SMTP response on success, or `error` on failure. The
result also carries `sent_copy` (where the copy went, or why none was saved)
and, for a reply or forward, `original_mark`. A missing copy or mark never turns
a sent message into an error, since the mail has already gone.

## Error codes

| Code | When |
|---|---|
| `[ECOMPANY_NOT_ALLOWED]` | Calling company isn't in the mailbox's `allowedCompanies`, or the list is empty. |
| `[<SMTP_CODE>]` | Wrapped from nodemailer / SMTP server (e.g. `[EAUTH]`, `[ETIMEDOUT]`, `[ESOCKET]`). |
| `[SMTP_ERROR]` | Generic fallback when nodemailer didn't supply a code. |
| `[ESEND_TOO_LATE]` | The call had used 25 of the host's 30 seconds before SMTP could start, so nothing was sent. Usually the mailbox's shared connection was busy or stalled (a large list loading, say) or signing in was slow. Safe to retry. |

## Authors

Barry Carr · Tony Allard
### Support Desk vendor escalations

Support Desk can deliver a reviewed, person-confirmed vendor email through a configured mailbox. Enable sending, assign the company to that mailbox, and add exact vendor addresses under **Support Desk vendor recipients** (`supportRecipients`). Set the mailbox key as the software route's outbound account in Support Desk. An empty recipient list disables this integration. Credentials stay in Email Tools. Restart this plugin after changing the mailbox company list to refresh event subscriptions; every delivery also rechecks the current company ACL and recipient opt-in.

This integration sends one plain-text email with no CC, BCC or attachments. Host-authenticated events and immutable fingerprints bind the reviewed destination/content. A durable metadata ledger prevents replaying a delivery ID. A response lost after SMTP started is unknown, never an invitation to resend. A sent receipt means SMTP acceptance, not recipient delivery/read confirmation. Source email replies and automatic Jira form intake are not part of this adapter.
