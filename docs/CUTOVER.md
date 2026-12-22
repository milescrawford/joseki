# Switching joseki.cat to the rebuild

**Status:** joseki.cat switched to the rebuild on 2026-12-21 (about 4 minutes down). The old site's deployment (CloudFront `ECI832MQ2PI3L`, bucket `joseki.milescrawford.com`, the Chalice API and `api.joseki.cat`) was deleted on 2026-12-22, so "Rolling back" below can no longer be done; the old `joseki` data bucket is kept as a backup. `master` took over from `rebuild` on 2026-12-22, as described in the last section; the `rebuild` branch, the old deploy's secrets and the old API's IAM role were then removed.

Every step needs Miles's go-ahead. Commands run from the repo root on a machine with AWS credentials for account 921103318190 (us-east-1).

## How it is set up today
- Route 53 zone `joseki.cat` (`Z06629202CBAD3P5O5FI9`). The apex `joseki.cat` is an A alias to the old CloudFront distribution `ECI832MQ2PI3L` (`d25k1kb1s5arw2.cloudfront.net`, serving the old S3 website bucket). There is no AAAA record.
- `api.joseki.cat` (the old API) and `login.joseki.cat` (Cognito sign-in) stay as they are.
- ACM certificate `arn:aws:acm:us-east-1:921103318190:certificate/582bad74-d5aa-4b4f-8d30-06d0ca730e87` covers `joseki.cat` and `*.joseki.cat`. It is issued and renews automatically (its DNS validation record is in the zone). The old distribution and Cognito's sign-in domain already use it. Reuse it; no new certificate is needed.
- CloudFront lets a domain name belong to only one distribution at a time. The old distribution must release `joseki.cat` before the prod distribution can claim it. joseki.cat is down from that moment until the prod distribution has deployed, usually 5–10 minutes. Pick a quiet time.

## Before
1. Rehearse on staging: `pnpm --filter @joseki/migrate migrate --table <staging TableName>` (dry run), then with `--write`. Sign in on staging and check a few libraries.
2. Promote to prod without the domain (`gh workflow run Rebuild --ref rebuild`). Check it at its CloudFront URL (the `SiteUrl` in the run summary).
3. Commit, without deploying yet, the domain in the `prod` entry of `infra/lib/config.ts`:
   `siteDomain: { name: "joseki.cat", certificateArn: "arn:aws:acm:us-east-1:921103318190:certificate/582bad74-d5aa-4b4f-8d30-06d0ca730e87" }`.
   Its sign-in client then allows `https://joseki.cat/login/` instead of the CloudFront URL.

## Cutover
Do steps 2–4 by hand, back to back, not through the promotion workflow. Its browser tests would run against joseki.cat before DNS points at the new site.

1. Migrate: `pnpm --filter @joseki/migrate migrate --table <prod TableName> --write`. Check the counts; investigate anything skipped.
2. Release the domain from the old distribution. This starts the outage. Save its current config and remove the alias:
   ```sh
   aws cloudfront get-distribution-config --id ECI832MQ2PI3L > old-dist.json   # keep this for rollback
   jq '.DistributionConfig | .Aliases = {Quantity: 0} | .ViewerCertificate = {CloudFrontDefaultCertificate: true, MinimumProtocolVersion: "TLSv1", CertificateSource: "cloudfront"}' old-dist.json > old-dist-noalias.json
   aws cloudfront update-distribution --id ECI832MQ2PI3L --if-match "$(jq -r .ETag old-dist.json)" --distribution-config file://old-dist-noalias.json
   ```
3. Deploy prod with the domain: `pnpm --filter @joseki/web build && cd infra && npx cdk deploy JosekiCat-prod -c stage=prod`. Note the `CloudFrontDomain` output.
4. Point DNS at it with one atomic change (A and AAAA; `Z2FDTNDATAQYW2` is CloudFront's fixed zone id for alias targets):
   ```sh
   aws route53 change-resource-record-sets --hosted-zone-id Z06629202CBAD3P5O5FI9 --change-batch '{
     "Comment": "joseki.cat -> rebuild",
     "Changes": [
       {"Action": "UPSERT", "ResourceRecordSet": {"Name": "joseki.cat.", "Type": "A",
         "AliasTarget": {"HostedZoneId": "Z2FDTNDATAQYW2", "DNSName": "<CloudFrontDomain>.", "EvaluateTargetHealth": false}}},
       {"Action": "UPSERT", "ResourceRecordSet": {"Name": "joseki.cat.", "Type": "AAAA",
         "AliasTarget": {"HostedZoneId": "Z2FDTNDATAQYW2", "DNSName": "<CloudFrontDomain>.", "EvaluateTargetHealth": false}}}
     ]}'
   ```
   Route 53 alias records to CloudFront resolve with a 60-second TTL, so this takes effect within minutes. CloudFront routes by host name, so joseki.cat is served by the new site once step 3 finishes, even before DNS changes.
5. Verify: `BASE_URL=https://joseki.cat E2E_EMAIL=... E2E_PASSWORD=... pnpm --filter @joseki/web e2e`. Also sign in by hand and check your own library. Signed-out users keep their browser data, because the site stays on the same domain.
6. Once DNS has settled (an hour is plenty), run step 1 again. It only refreshes copies whose old file changed since, never replaces data saved on the new site, and lists any `conflict` (changed on both) for a manual look.
7. Stop writes on the old site: remove or disable the old Chalice API (`/store`, `/store-score`). Keep the old `joseki` bucket as a read-only backup. Later, delete the old distribution `ECI832MQ2PI3L` and the `api.joseki.cat` record.

From then on, `gh workflow run Rebuild --ref rebuild` deploys prod with the domain, and its browser tests check joseki.cat, until `master` takes over (next section).

## Afterwards: `rebuild` becomes `master`
The end state: `master` is the only long-lived branch and holds the rebuild. Staging (staging.joseki.cat, `JosekiCat-staging`) and prod (joseki.cat, `JosekiCat-prod`) both stay. Every push to `master` deploys staging, runs all the tests against it, and on success deploys the same commit to prod and tests that. Pull requests get the checks only. Do this once the old site is retired (cutover step 7: old API off, nothing left that needs `main.yml`).

`master` is an ancestor of `rebuild` (nothing was committed to `master` since the rebuild started), so `master` is fast-forwarded, not merged.

1. **Let `master` deploy.** In `infra/bin/app.ts`, set the `JosekiCat-github` stack's `branches` to `["rebuild", "master"]` and deploy it by hand: `cd infra && npx cdk deploy JosekiCat-github`. The deploy role then trusts runs on either branch. The other stacks are not touched.
2. **On `rebuild`, in one commit:**
   - Delete `.github/workflows/main.yml` (the old site's deploy). This must land before `master` moves: otherwise the push to `master` runs it and redeploys the old site and API.
   - Delete `site/`, `api/`, and the old `.gitignore` lines (`.chalice`, `__pycache__`).
   - Rename `.github/workflows/rebuild.yml` to `deploy.yml` (workflow name `Deploy`) and change it to:
     - triggers: `pull_request`, `push` to `master`, `workflow_dispatch` (input `sha`, to redeploy or roll back to a given commit);
     - `check` (typecheck, unit tests, build, local browser tests) on every run except `workflow_dispatch`;
     - `deploy-staging`, `needs: check`, on pushes to `master`: deploy `JosekiCat-staging`, then browser tests against it, signed in (`E2E_EMAIL`/`E2E_PASSWORD`);
     - `deploy-prod`, `needs: deploy-staging`, on pushes to `master`: check out the same commit, deploy `JosekiCat-prod`, browser tests against joseki.cat, signed in. On `workflow_dispatch` it runs alone, for the given `sha`;
     - concurrency groups `deploy-staging` and `deploy-prod`, never cancelled mid-deploy. A newer push waiting in line replaces an older one that hasn't started, so prod always ends at the newest commit that passed staging.
   - Update `CLAUDE.md` (no `rebuild` branch or "until cutover" notes; a push to `master` deploys staging, then prod) and the workflow references in `infra/bin/app.ts` and `README`s.
   - Check it before pushing: `pnpm typecheck`, `pnpm test`, `pnpm --filter @joseki/web e2e`, `npx cdk synth`.
3. **Push `rebuild`.** Nothing runs: GitHub reads the workflows from the pushed commit, and the new one only deploys from `master`.
4. **Move `master`:** `git push origin rebuild:master` (a fast-forward; use `git push origin origin/rebuild:master` if the local branch is behind). That push runs the new workflow end to end: staging, then prod. Watch it: `gh run watch`. If prod's tests fail, prod keeps the commit it was given, and `gh workflow run Deploy -f sha=<last good commit>` puts the previous one back.
5. **Tidy up:**
   - Delete the `rebuild` branch on GitHub (`git push origin --delete rebuild`) and locally. Set `branches: ["master"]` in `infra/bin/app.ts` and deploy `JosekiCat-github` again.
   - Delete the `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` repository secrets (only `main.yml` used them) and deactivate their IAM access key.
   - Optional: protect `master` so changes go through a pull request with `check` passing, since every push now deploys to prod.

## Rolling back
1. Remove `siteDomain` from `prod` in `infra/lib/config.ts` and `npx cdk deploy JosekiCat-prod -c stage=prod`, which releases `joseki.cat` from the prod distribution.
2. Give it back to the old distribution: `aws cloudfront update-distribution --id ECI832MQ2PI3L --if-match <its current ETag> --distribution-config` with the `DistributionConfig` saved in `old-dist.json`.
3. Point DNS back: UPSERT the A record's alias to `d25k1kb1s5arw2.cloudfront.net.`, and DELETE the AAAA record.

The old bucket was never modified, so it still has everything saved there; anything saved only on the new site would need copying back by hand. A rollback is another 5–10 minute outage, like the cutover.
