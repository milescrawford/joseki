# Switching joseki.cat to the rebuild

Every step needs the owner's go-ahead. Commands run from the repo root on a machine with AWS credentials for account 921103318190 (us-east-1).

## Before
1. Rehearse on staging: `pnpm --filter @joseki/migrate migrate --table <staging TableName>` (dry run), then with `--write`. Sign in on staging and check a few libraries.
2. Get an ACM certificate for `joseki.cat` in us-east-1 and add `siteDomain` to the `prod` entry in `infra/lib/config.ts`.

## Cutover
1. Deploy prod: `gh workflow run Rebuild --ref rebuild` (promotes what staging runs), or by hand `pnpm --filter @joseki/web build && cd infra && npx cdk deploy JosekiCat-prod -c stage=prod`. The prod table starts empty.
2. Migrate: `pnpm --filter @joseki/migrate migrate --table <prod TableName> --write`. Check the counts; investigate anything skipped.
3. Point `joseki.cat` DNS at the prod CloudFront distribution. The site stays on the same domain, so signed-out users' browser data carries over.
4. Once DNS has settled (after the old record's TTL), run step 2 again. It only refreshes copies whose old file changed since, never replaces data saved on the new site, and lists any `conflict` (changed on both) for a manual look.
5. Stop writes on the old site: remove or disable the old Chalice API (`/store`, `/store-score`). Keep the old `joseki` bucket as a read-only backup.

## Rolling back
Point DNS back at the old site. The old bucket was never modified, so it still has everything saved there; anything saved only on the new site would need copying back by hand.
