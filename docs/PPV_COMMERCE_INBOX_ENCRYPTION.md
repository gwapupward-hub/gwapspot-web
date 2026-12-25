# PPV Commerce inbox: encrypted storage

Devnet only. The inbox stores agreement content, terms and title with AES-256-GCM.
Still readable in storage: wallets, hashes, versions, state and times, which are public on chain, and
three things that are not: when a copy was stored, who gave up or stored a copy, and how long the text is.
The server holds the key, so this protects a copied or leaked database and its
backups. It does not hide documents from someone who controls the running app. Someone who can *write* to
the database cannot read or forge a text, but can put back an older encrypted copy or undo a party's deletion.

## Keys

`PPV_INBOX_ENCRYPTION_KEYS=id:base64key[,id:base64key]`. The first writes; all can read.

* Create with `openssl rand -base64 32`. One set per environment. Mark it sensitive.
* Keep a sealed copy away from the database and its backups. **A lost key means lost documents.**
* Without a valid key the inbox answers 503 and writes nothing. Deletion still works.

**Rotate:** 1. add the new key in *second* place and deploy everywhere, so that every instance can read it;
2. move it to first place and deploy; 3. run the migration with `--apply` until `rotate` is 0; 4. keep the old key until
backups that need it have expired, then remove it. After a suspected leak do this at once: rotation does not protect a copy already taken.

## The command

`npm run ppv:inbox:migrate` only reports. `-- --apply --host <storage host>` writes. It is safe to stop and repeat.

| Count | Meaning |
| --- | --- |
| `current` | nothing to do |
| `reindex` | readable, but missing from a party's list; repaired |
| `encrypt`, `rotate` | moved to the active key |
| `unverified` | **left readable.** The chain has no such agreement, or another version. Decide for each, see below |
| `refused` | text does not match its hashes, or no listed key opens it. Nothing is changed |
| `failed` | storage or chain did not answer; run it again |

For `unverified` and `refused` it prints a hashed ID. `--erase-unverified <ID,...>` erases such records. `--accept-unverified <ID,...>` encrypts them as they
are, which makes an invented record look genuine: only for one you have checked.

### Accounts deleted lately

`-- --cleanup --login-app <app id>` looks again at accounts whose deletion was asked for in the last 30 days. With `--apply --host --expect <affected>` it ends their access
to what they had stored themselves. See "Cleanup" below. The warning about the wrong login app in the next section applies here too.

### Parties without an account

`npm run ppv:inbox:migrate -- --absent --login-app <app id>` finds texts of parties that wrote, stored or signed them and have no account
any more. With `--apply --host` it ends their access by the usual rule, which can erase the text.

**It believes the login provider. With the wrong app, people look gone who are not, and their texts would be erased.** The app id you type is only
compared with the setting; nothing can tell whether that setting belongs to this storage. So look at `withAccount` and `affected` in the report first. If they are
not plausible, stop. Writing needs `--expect <affected>`. Take a backup before.

### Agreements that ended

`-- --ended --days <N>` counts agreements that ended more than N days ago and prints a hashed ID for each. With `--apply --host --expect <due>` it
erases those texts for both parties. `--keep <ID,...>` leaves some out, for example because of a dispute. Run the report **with** `--keep` and use the number it gives then.
Write several IDs with commas and without spaces, and `--keep` only once. The command stops at anything it does not understand and at an ID that matches no record. See "Retention" below. Take a backup before.

## First migration

1. Take a backup. It contains readable text, so give it an end date.
2. Set the key and `PPV_COMMERCE_INBOX_READ_LEGACY=true`; deploy; wait until no older build runs.
3. Report, then `--apply`, until `encrypt` and `reindex` are 0. Decide about every `unverified` record: after step 5 nobody sees it, but its
   text would stay readable in storage.
4. Run `--absent`, look at the numbers, then apply: accounts deleted before this build may have left texts, and until step 3 an account
   deletion can miss a text the old 64-entry list had dropped.
5. Set `PPV_COMMERCE_INBOX_READ_LEGACY=false`. Until then a readable record is accepted without proof of origin.

**Old copies remain** in database history and backups until those expire.

## Rolling back

**Set `PPV_COMMERCE_INBOX_ENABLED=false` before deploying the older build, and keep the keys.** The older build then neither
reads nor writes the inbox. If it runs with the inbox on, it stores readable text, shortens lists to 64 entries and forgets who
gave up a copy, so an agreement someone deleted can come back to them.

The older build does not clean the inbox when an account is deleted. After rolling forward run the migration, then `--absent`, both with
`--apply`, before switching the inbox on. There is deliberately no tool that decrypts storage.

## Deleting

`DELETE /api/ppv/commerce/inbox?agreement=<address>` and account deletion end the wallet's access. The other party keeps
its copy if it wrote, stored or signed that version; otherwise the text is erased for both. If the chain cannot be asked about a missing
signature, the copy is kept. The last party to leave erases the text. The chain record cannot be deleted.

Account deletion covers every wallet linked at that moment, and earlier wallets that no account holds. A wallet that moved to another
account keeps its agreements. It leaves a mark for each wallet (hashed wallet, hashed account, time) for 365 days, or until the wallet uses the inbox
again. A sync of the deleted account, or of a session that outlived it, is refused. When the other party leaves, a marked wallet that no account holds does not count as
someone who keeps the text. An agreement the other party stores meanwhile is there if the wallet returns.

If a deletion fails before the login provider was asked, the marks go. If it fails after that, the provider may still complete it. The inbox then
stays closed to the account for ten minutes and opens again by itself. Trying the deletion again works at once.

A new version is a new proposal: it reaches a party that gave up an earlier one. A revision counts as a party's own if that party stored it here.

Not covered: agreements of an embedded wallet cannot be listed or deleted one by one while another wallet is linked; account deletion covers them.

## Cleanup

A process that dies between storing a text and its last check can leave the text of a deleted account behind. The cleanup finds it. Account deletion puts
each wallet's list on a queue (hashes and a time, no wallet and no account). From 15 minutes later the cleanup goes through these lists. It ends access by the
usual rule, only to texts the wallet stored itself, and only for wallets that still carry the mark of the deletion and that no account holds. It asks the login provider before each text.
What the other party stored since then stays for a wallet that returns. If the provider or
storage does not answer it erases nothing and tries again next time. An entry leaves the queue after a day without a find, and after 30 days in any case.

`GET /api/ppv/commerce/inbox/cleanup` with `CRON_SECRET` runs it. It is off unless `PPV_COMMERCE_INBOX_CLEANUP` is `report` or `apply`, and no schedule is set.
**In every environment start with `report` and look at the numbers.** The route believes the login provider just as the command does. Once a day is enough. It answers and logs counts only:
`waiting` too new, `clean` nothing left, `held` the wallet is in use, `affected` something left, `released` and `erased` what was done, `failed`, `remaining` next run.
Status 500 means something failed. If it goes on for days, look into it: after 30 days only `--absent` finds the rest.

One case it does not find: the login provider reports a failed deletion, the person goes on using the inbox after ten minutes, and the provider still completes the deletion
later. Run the `--absent` report once a month for that.

An erased text cannot be brought back except from a backup. To undo a mistake, set the switch to empty first. "Restoring" then puts back the **whole** database, with everything else stored in it since; to
save only the texts, restore into a separate database and copy the records by hand.

## Retention

Nothing expires by itself. Only `--ended` erases by age, and only what the chain proves: an agreement that was cancelled (from that moment), or that both parties
did not sign in time (from its end date). **A signed agreement never counts as ended**, because the chain does not record that it was carried out. A record the chain does not know is left alone.
The period is a policy decision and has no default.

## Limits

One wallet can put 20 new agreements a day into another wallet's inbox; revisions do not count. A list holds 1,024 entries and shows the newest 64.
A stored version that is newer than the chain, which only a changed database or a reset test
network can cause, blocks storing that agreement until it is deleted.
Someone with many wallets can still crowd an inbox; the chain record stays reachable by its address.

## Restoring

Restore the database with the inbox off, then set every key that was active at any time covered by the backup. Before switching the inbox on: run the
migration with `--apply` (a backup from before the first migration holds readable text), then `--absent`, which repeats
account deletions made since the backup, for parties that wrote, stored or signed a text. `--cleanup` cannot do this: its queue is as old as the backup. **Single agreements deleted since then come back** and must be
deleted again by their party.
