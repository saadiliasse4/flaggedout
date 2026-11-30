# Project instructions

## Publishing

Do not push unless the user explicitly asks to push. When they do, publish the
same latest project version to both repositories:

1. Review the changes and verify that no credentials, tokens, or secrets are
   included.
2. Commit the latest changes with a descriptive message.
3. Authenticate as `mintorasol` and push `origin` to `main`:
   `https://github.com/mintorasol/flaggedout2D.git`
4. Authenticate as `saadiliasse4` and push `backup` to `main`:
   `https://github.com/saadiliasse4/flaggedout.git`
5. Verify that both repositories contain the same latest commit hash, and
   report each push result separately.
6. When deployment access is available, check whether Vercel and Railway have
   started deploying that version and report the result.

Never force-push, overwrite remote history, or discard remote changes without
the user's explicit permission. If a repository appears to have been renamed,
verify its canonical URL before changing its remote. Do not ask which account
to use; follow the account-to-remote mapping above.
