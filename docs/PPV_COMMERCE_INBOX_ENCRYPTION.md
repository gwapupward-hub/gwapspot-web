# PPV Commerce inbox: encrypted storage

Devnet only. The inbox stores agreement content, terms and title with AES-256-GCM.
Wallets, hashes, versions, state and times stay readable: they are public on chain.
The server holds the key, so this protects a copied or leaked database and its
backups. It does not hide documents from someone who controls the running app.

## Keys

`PPV_INBOX_ENCRYPTION_KEYS=id:base64key[,id:base64key]`. The first writes; all can read.

* Create with `openssl rand -base64 32`. One set per environment. Mark it sensitive.
* Keep a sealed copy away from the database and its backups. **A lost key means lost documents.**
* Without a valid key the inbox answers 503 and writes nothing. Deletion still works.

**Rotate:** put the new key first and keep the old one; deploy everywhere; run the migration
with `--apply` until `rotate` is 0; keep the old key until backups that need it have expired; remove it.
After a suspected leak do this at once: rotation does not protect a copy already taken.

## First migration

1. Take a backup. It contains readable text, so give it an end date.
2. Set the key and `PPV_COMMERCE_INBOX_READ_LEGACY=true`; deploy; wait until no older build runs.
3. `npm run ppv:inbox:migrate`, look at the counts, then repeat with `--apply --host <storage host>`.
4. Repeat until `encrypt` is 0. It is safe to stop and restart.
5. Set `PPV_COMMERCE_INBOX_READ_LEGACY=false`. Until then a readable record is accepted without proof of origin.

`refused` means the text does not match its hashes, or no listed key opens it. Nothing is changed. Look at each one.

**Old copies remain** in database history and backups until those expire.

## Rolling back

Deploy the older build and **keep the keys**. It ignores encrypted records: they are hidden, not
lost, and return with the newer build. An agreement synced meanwhile is stored readable again, so
run the migration once more after rolling forward. There is deliberately no tool that decrypts storage.

## Deleting

`DELETE /api/ppv/commerce/inbox?agreement=<address>` and account deletion give up the wallet's copy.
The text is erased when the other party neither wrote nor signed the agreement, or gave up its copy too.
Otherwise the other party keeps its copy. The chain record cannot be deleted.

`PPV_COMMERCE_INBOX_RETENTION_DAYS` adds an end date. It is empty by default, because the period is a policy
decision. It applies when a record is next written or migrated.

## Restoring

Restore the database, then set every key that was active at any time covered by the backup. Run the
report: `refused` must be 0. Deletions made after the backup must be repeated, so keep a list of
deleted agreements for as long as backups live.
