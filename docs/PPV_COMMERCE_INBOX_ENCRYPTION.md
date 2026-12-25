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
| `unverified` | **left readable.** The chain has no such agreement, or another version. Look at it; `--accept-unverified` encrypts it anyway |
| `refused` | text does not match its hashes, or no listed key opens it. Nothing is changed |
| `overdue` | past the retention period. Kept, without an end date, unless `--erase-overdue` is given |
| `failed` | storage or chain did not answer; run it again |

`-- --orphans` finds texts whose parties have all given up their copy or have no account. With `--apply --host` it erases them.
It asks the login provider about each wallet.

## First migration

1. Take a backup. It contains readable text, so give it an end date.
2. Set the key and `PPV_COMMERCE_INBOX_READ_LEGACY=true`; deploy; wait until no older build runs.
3. Report, then `--apply`, until `encrypt` and `reindex` are 0.
4. Run `--orphans`, then with `--apply`: accounts deleted before this build may have left texts, and until step 3 an account
   deletion can miss a text the old 64-entry list had dropped. **Repeat it monthly:** a text whose author left before this build is
   kept for the other party, and becomes unreachable only when that party leaves too.
5. Set `PPV_COMMERCE_INBOX_READ_LEGACY=false`. Until then a readable record is accepted without proof of origin.

**Old copies remain** in database history and backups until those expire.

## Rolling back

**Set `PPV_COMMERCE_INBOX_ENABLED=false` before deploying the older build, and keep the keys.** The older build then neither
reads nor writes the inbox. If it runs with the inbox on, it stores readable text, shortens lists to 64 entries and forgets who
gave up a copy, so an agreement someone deleted can come back to them.

The older build does not clean the inbox when an account is deleted. After rolling forward run the migration, then `--orphans`, both with
`--apply`, before switching the inbox on. There is deliberately no tool that decrypts storage.

## Deleting

`DELETE /api/ppv/commerce/inbox?agreement=<address>` and account deletion end the wallet's access. The other party keeps
its copy if it wrote, stored or signed that version; otherwise the text is erased for both. If the chain cannot be asked about a missing
signature, the copy is kept. The last party to leave erases the text. The chain record cannot be deleted.

Account deletion covers every wallet linked at that moment, and earlier wallets that no account holds. A wallet that moved to another
account keeps its agreements. It leaves a mark for each wallet (hashed wallet, hashed account, time) so that a sync still under way, or a
later one by the other party, does not bring a text back. The mark goes when the wallet uses the inbox again.

Not covered: agreements of an embedded wallet cannot be listed or deleted one by one while another wallet is linked; account deletion covers them.

`PPV_COMMERCE_INBOX_RETENTION_DAYS` adds an end date, counted from the last time the text was stored. It is empty by
default, because the period is a policy decision. The migration applies a changed setting to existing records.

## Limits

One wallet can put 20 new agreements a day into another wallet's inbox. A list holds 1,024 entries and shows the newest 64.
Someone with many wallets can still crowd an inbox; the chain record stays reachable by its address.

## Restoring

Restore the database, then set every key that was active at any time covered by the backup. Before switching the inbox on: run the
migration with `--apply` (a backup from before the first migration holds readable text), then `--orphans` with `--apply`, which repeats
account deletions made since the backup. **Single agreements deleted since then come back** and must be deleted again by their party.
