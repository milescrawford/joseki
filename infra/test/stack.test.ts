import { describe, expect, it } from "vitest";
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { stages } from "../lib/config.js";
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

  it("serves /api/* through CloudFront without caching", () => {
    t.hasResourceProperties("AWS::CloudFront::Distribution", {
      DistributionConfig: Match.objectLike({ CacheBehaviors: [Match.objectLike({ PathPattern: "/api/*" })] }),
    });
  });
});
