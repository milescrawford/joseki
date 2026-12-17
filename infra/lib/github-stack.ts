import { CfnOutput, Stack, type StackProps } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

export type GithubStackProps = StackProps & {
  repo: string; // "owner/name"
  /** Branches allowed to deploy. */
  branches: string[];
  /** ARN of an existing GitHub OIDC provider in the account, if there is one. */
  existingProviderArn?: string;
};

/**
 * Lets GitHub Actions deploy with short-lived credentials instead of stored
 * AWS keys. The role can only assume the CDK bootstrap roles, so what it can
 * change is exactly what `cdk deploy` can change.
 */
export class GithubDeployStack extends Stack {
  constructor(scope: Construct, id: string, props: GithubStackProps) {
    super(scope, id, props);

    const provider = props.existingProviderArn
      ? iam.OidcProviderNative.fromOidcProviderArn(this, "GithubOidc", props.existingProviderArn)
      : new iam.OidcProviderNative(this, "GithubOidc", {
          url: "https://token.actions.githubusercontent.com",
          clientIds: ["sts.amazonaws.com"],
        });

    const role = new iam.Role(this, "DeployRole", {
      roleName: "joseki-github-deploy",
      description: `GitHub Actions deploys for ${props.repo}`,
      assumedBy: new iam.WebIdentityPrincipal(provider.oidcProviderArn, {
        StringEquals: { "token.actions.githubusercontent.com:aud": "sts.amazonaws.com" },
        StringLike: {
          "token.actions.githubusercontent.com:sub": props.branches.map((b) => `repo:${props.repo}:ref:refs/heads/${b}`),
        },
      }),
    });
    role.addToPolicy(
      new iam.PolicyStatement({
        actions: ["sts:AssumeRole"],
        resources: [`arn:aws:iam::${this.account}:role/cdk-*-${this.account}-${this.region}`],
      }),
    );
    role.addToPolicy(new iam.PolicyStatement({ actions: ["cloudformation:DescribeStacks"], resources: ["*"] }));

    new CfnOutput(this, "DeployRoleArn", { value: role.roleArn });
  }
}
