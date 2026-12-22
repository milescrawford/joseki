# Switching joseki.cat to the rebuild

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

From then on, `gh workflow run Rebuild --ref rebuild` deploys prod with the domain, and its browser tests check joseki.cat.

## Rolling back
1. Remove `siteDomain` from `prod` in `infra/lib/config.ts` and `npx cdk deploy JosekiCat-prod -c stage=prod`, which releases `joseki.cat` from the prod distribution.
2. Give it back to the old distribution: `aws cloudfront update-distribution --id ECI832MQ2PI3L --if-match <its current ETag> --distribution-config` with the `DistributionConfig` saved in `old-dist.json`.
3. Point DNS back: UPSERT the A record's alias to `d25k1kb1s5arw2.cloudfront.net.`, and DELETE the AAAA record.

The old bucket was never modified, so it still has everything saved there; anything saved only on the new site would need copying back by hand. A rollback is another 5–10 minute outage, like the cutover.
