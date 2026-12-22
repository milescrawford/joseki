/** Settings that differ between staging and production. */
export type StageConfig = {
  stage: "staging" | "prod";
  /** The existing Cognito user pool (kept so nobody has to sign up again). */
  userPoolId: string;
  /** The existing Cognito hosted sign-in domain. */
  cognitoDomain: string;
  /**
   * Optional custom domain for the site, with an ACM certificate in us-east-1.
   * With `hostedZone`, the stack also creates the DNS records (A and AAAA) in
   * that Route 53 zone; without it, DNS is managed by hand (prod: docs/CUTOVER.md).
   */
  siteDomain?: { name: string; certificateArn: string; hostedZone?: { id: string; name: string } };
  /** Extra sign-in callback origins, e.g. local development. */
  extraOrigins: string[];
};

/** Covers joseki.cat and *.joseki.cat; renews automatically (DNS validated). */
const JOSEKI_CAT_CERT = "arn:aws:acm:us-east-1:921103318190:certificate/582bad74-d5aa-4b4f-8d30-06d0ca730e87";
const JOSEKI_CAT_ZONE = { id: "Z06629202CBAD3P5O5FI9", name: "joseki.cat" };

const shared = {
  userPoolId: "us-east-1_EveEoZbAP",
  cognitoDomain: "login.joseki.cat",
};

export const stages: Record<StageConfig["stage"], StageConfig> = {
  staging: {
    stage: "staging",
    ...shared,
    siteDomain: { name: "staging.joseki.cat", certificateArn: JOSEKI_CAT_CERT, hostedZone: JOSEKI_CAT_ZONE },
    extraOrigins: ["http://localhost:5173"],
  },
  // No hostedZone: joseki.cat's DNS records are switched by hand (docs/CUTOVER.md).
  prod: { stage: "prod", ...shared, siteDomain: { name: "joseki.cat", certificateArn: JOSEKI_CAT_CERT }, extraOrigins: [] },
};
