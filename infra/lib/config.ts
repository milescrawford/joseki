/** Settings that differ between staging and production. */
export type StageConfig = {
  stage: "staging" | "prod";
  /** The existing Cognito user pool (kept so nobody has to sign up again). */
  userPoolId: string;
  /** The existing Cognito hosted sign-in domain. */
  cognitoDomain: string;
  /** Optional custom domain for the site, with an ACM certificate in us-east-1. */
  siteDomain?: { name: string; certificateArn: string };
  /** Extra sign-in callback origins, e.g. local development. */
  extraOrigins: string[];
};

const shared = {
  userPoolId: "us-east-1_EveEoZbAP",
  cognitoDomain: "login.joseki.cat",
};

export const stages: Record<StageConfig["stage"], StageConfig> = {
  staging: { stage: "staging", ...shared, extraOrigins: ["http://localhost:5173"] },
  // At switch-over, add siteDomain: { name: "joseki.cat", certificateArn: "..." }.
  prod: { stage: "prod", ...shared, extraOrigins: [] },
};
