# Inviting someone, and a forgotten password

> **Durable doc**: the one-time links that make an account or reset a password,
> why each works on one editor only, and what a reset ends.

**Settings › People** lists who has an account. From there a signed-in person
makes a link and sends it however they like; the editor sends no mail.

- **An invite** lets someone choose a password for the email it was made for.
  It works once, for 7 days.
- **A reset link** lets someone with an account choose a new password. It works
  once, for 24 hours.

There are no roles: an account can do everything, and the page says so.

With nobody signed in to make one, use the command line, on the machine the
editor runs on and with that editor's `CONTENT_DIRECTORY` and
`SETTINGS_DIRECTORY`:

```bash
pnpm account-link reset you@example.com --address http://my-pc:3000
```

`pnpm create-user` still makes an account with a password typed there. Both
ways commit the account (`controller/account/accounts.ts`): an uncommitted one
stops every sync.

## Which editor a link works on

The one that made it, and no other. The link is kept beside that editor's
sessions (`<settings>/auth`, `packages/auth/links.ts`), never in the content.

- Two editors that both had it could each accept it before their next sync, and
  "works once" would be untrue.
- The content's history is for ever; a link is for days.

What the link does is a change to `users/<email>`, committed as Change password
is, so the other editor has the account or the new password after its next
sync. If the same account changed on both before a sync, Sync & upkeep asks
which to keep, as for any file.

The link carries the address the People page was open at, because an editor has
no one address (47e). Made at `localhost` it opens nowhere else, and the page
says that. Whoever gets it must be able to reach the address: neither editor is
on the internet.

## What stops a link

Using it, its time running out, Cancel, a newer link for the same email, an
account made another way (an invite), or the password changing first (a reset:
it holds a mark of the password it replaces). Every one gets the same answer,
"This link doesn't work", with no word on which, or on whether an email has an
account.

## What a reset ends

- **Every sign-in of that account.** Here at once. On the other editor when the
  file reaches it: the file's `signedOutBefore` says that sign-ins from before
  the reset don't count (`sessionStands`). Change password doesn't write it,
  since it keeps the browser it was made in.
- **API tokens stay**, unless the person ticks the box to stop them too.

## What is trusted

- **The secret** is 32 random bytes. The store keeps its hash.
- **It is after the `#`**, which a browser never sends: not to a server's or
  proxy's log, not as a `Referer`, not to a chat app drawing a preview. The page
  reads it and sends it in a form's body. Opening the page uses nothing up.
- **Your own password** is asked before a link is made, and a wrong one counts
  as a wrong sign-in. Otherwise a browser left signed in could reset its owner's
  password, which Change password refuses.
- **Once, however many press**: the link is taken out of the store in one step,
  under the content's write lock, before the account is touched. If the save
  then fails, it is put back.
- **Sixty tries a minute** in all, signed out. A password is hashed only for a
  link that opens something.
- Someone signed in as somebody else is told whose link it is, and can't use it
  without signing out: the device may hold that person's unsent changes.

## Another editor

The links, the page's form (`AccountLinkForm`) and the limit are in
`packages/auth`. The portfolio editor would need its own actions, a People page
and `/account-link`, and a committed way to write its user files.
