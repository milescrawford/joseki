import { describe, expect, it } from "vitest";
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { stages } from "../lib/config.js";
import { GithubDeployStack } from "../lib/github-stack.js";
import { JosekiStack } from "../lib/joseki-stack.js";

const synth = (stage: "staging" | "prod") =>
  Template.fromStack(new JosekiStack(new App(), `T-${stage}`, { config: stages[stage], env: { account: "111111111111", region: "us-east-1" } }));

describe("JosekiStack", () => {
  const t = synth("staging");

  it("checks Cognito tokens on every API route", () => {
    t.resourceCountIs("AWS::ApiGatewayV2::Route", 4);
    t.allResourcesProperties("AWS::ApiGatewayV2::Route", { AuthorizationType: "JWT" });
    t.hasResourceProperties("AWS::ApiGatewayV2::Authorizer", {
      AuthorizerType: "JWT",
      JwtConfiguration: { Issuer: "https://cognito-idp.us-east-1.amazonaws.com/us-east-1_EveEoZbAP" },
    });
  });

  it("adds a public PKCE client to the existing user pool", () => {
    t.hasResourceProperties("AWS::Cognito::UserPoolClient", {
      UserPoolId: "us-east-1_EveEoZbAP",
      GenerateSecret: false,
      AllowedOAuthFlows: ["code"],
      CallbackURLs: Match.arrayWith(["http://localhost:5173/login/"]),
    });
    t.resourceCountIs("AWS::Cognito::UserPool", 0);
  });

  it("runs the API on Node 24 with access to the table", () => {
    t.hasResourceProperties("AWS::Lambda::Function", { Runtime: "nodejs24.x", Environment: { Variables: { TABLE_NAME: Match.anyValue() } } });
  });

  it("keeps production data safe", () => {
    const p = synth("prod");
    p.hasResource("AWS::DynamoDB::GlobalTable", { DeletionPolicy: "Retain" });
    p.hasResourceProperties("AWS::DynamoDB::GlobalTable", { Replicas: [Match.objectLike({ DeletionProtectionEnabled: true })] });
  });

  it("never rewrites API errors into the web page", () => {
    const dist = Object.values(t.findResources("AWS::CloudFront::Distribution"))[0] as { Properties: { DistributionConfig: Record<string, unknown> } };
    expect(dist.Properties.DistributionConfig.CustomErrorResponses).toBeUndefined();
    t.hasResourceProperties("AWS::CloudFront::Function", { FunctionCode: Match.stringLikeRegexp("index.html") });
  });

  it("serves staging at staging.joseki.cat, with its DNS records", () => {
    t.hasResourceProperties("AWS::CloudFront::Distribution", {
      DistributionConfig: Match.objectLike({ Aliases: ["staging.joseki.cat"] }),
    });
    for (const Type of ["A", "AAAA"]) {
      t.hasResourceProperties("AWS::Route53::RecordSet", { Name: "staging.joseki.cat.", Type, HostedZoneId: "Z06629202CBAD3P5O5FI9" });
    }
    t.hasResourceProperties("AWS::Cognito::UserPoolClient", {
      CallbackURLs: ["https://staging.joseki.cat/login/", "http://localhost:5173/login/"],
    });
  });

  it("serves production at joseki.cat, leaving its DNS to the manual cutover", () => {
    const p = synth("prod");
    p.hasResourceProperties("AWS::CloudFront::Distribution", {
      DistributionConfig: Match.objectLike({ Aliases: ["joseki.cat"] }),
    });
    p.hasResourceProperties("AWS::Cognito::UserPoolClient", { CallbackURLs: ["https://joseki.cat/login/"] });
    p.resourceCountIs("AWS::Route53::RecordSet", 0);
  });

  it("serves /api/* through CloudFront without caching", () => {
    t.hasResourceProperties("AWS::CloudFront::Distribution", {
      DistributionConfig: Match.objectLike({ CacheBehaviors: [Match.objectLike({ PathPattern: "/api/*" })] }),
    });
  });
});

describe("GithubDeployStack", () => {
  const g = Template.fromStack(new GithubDeployStack(new App(), "G", { env: { account: "111111111111", region: "us-east-1" }, repo: "o/r", branches: ["rebuild"] }));
  it("trusts only the repo's allowed branches", () => {
    g.hasResourceProperties("AWS::IAM::Role", {
      AssumeRolePolicyDocument: Match.objectLike({
        Statement: [Match.objectLike({ Condition: Match.objectLike({ StringLike: { "token.actions.githubusercontent.com:sub": ["repo:o/r:ref:refs/heads/rebuild"] } }) })],
      }),
    });
  });
  it("can only assume the CDK bootstrap roles", () => {
    g.hasResourceProperties("AWS::IAM::Policy", {
      PolicyDocument: Match.objectLike({ Statement: Match.arrayWith([Match.objectLike({ Action: "sts:AssumeRole", Resource: "arn:aws:iam::111111111111:role/cdk-*-111111111111-us-east-1" })]) }),
    });
  });
});
