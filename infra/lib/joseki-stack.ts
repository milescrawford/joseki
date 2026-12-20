import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import * as apigw from "aws-cdk-lib/aws-apigatewayv2";
import { HttpJwtAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { NodejsFunction, OutputFormat } from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as targets from "aws-cdk-lib/aws-route53-targets";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import type { Construct } from "constructs";
import type { StageConfig } from "./config.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export type JosekiStackProps = StackProps & {
  config: StageConfig;
  /** Folder with the built web app. Omit to skip uploading it (e.g. in tests). */
  webDist?: string;
};

/**
 * Everything Joseki Cat runs on:
 *   CloudFront -> S3 (web app) and /api/* -> API Gateway (JWT checked) -> Lambda -> DynamoDB
 * Sign-in uses the existing Cognito pool through a new app client.
 */
export class JosekiStack extends Stack {
  constructor(scope: Construct, id: string, props: JosekiStackProps) {
    super(scope, id, props);
    const { config } = props;
    const isProd = config.stage === "prod";

    // Data: one item per user per kind (see apps/api/src/store.ts).
    const table = new dynamodb.TableV2(this, "UserData", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billing: dynamodb.Billing.onDemand(),
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: isProd,
      removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    });

    // Web app bucket, private; served only through CloudFront.
    const siteBucket = new s3.Bucket(this, "Site", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // API
    const fn = new NodejsFunction(this, "ApiFunction", {
      entry: path.join(root, "apps/api/src/handler.ts"),
      runtime: lambda.Runtime.NODEJS_24_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 256,
      timeout: Duration.seconds(10),
      environment: { TABLE_NAME: table.tableName },
      bundling: { format: OutputFormat.ESM, minify: true, sourceMap: true },
      logGroup: new logs.LogGroup(this, "ApiLogs", {
        retention: logs.RetentionDays.THREE_MONTHS,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
    });
    table.grantReadWriteData(fn);

    // Cognito: reuse the existing pool, add a client for the new app (public, PKCE code flow).
    const userPool = cognito.UserPool.fromUserPoolId(this, "UserPool", config.userPoolId);

    const cert = config.siteDomain
      ? acm.Certificate.fromCertificateArn(this, "SiteCert", config.siteDomain.certificateArn)
      : undefined;

    const api = new apigw.HttpApi(this, "Api", { createDefaultStage: true });

    // Single-page app: page paths like /edit/ load index.html. Done per request on the
    // site behavior only; distribution-wide error pages would also rewrite the API's 404s.
    const spaRewrite = new cloudfront.Function(this, "SpaRewrite", {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(
        'function handler(event) { var r = event.request; if (r.uri.indexOf(".") === -1) { r.uri = "/index.html"; } return r; }',
      ),
    });

    const distribution = new cloudfront.Distribution(this, "Cdn", {
      defaultRootObject: "index.html",
      domainNames: config.siteDomain ? [config.siteDomain.name] : undefined,
      certificate: cert,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        functionAssociations: [{ function: spaRewrite, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST }],
      },
      additionalBehaviors: {
        "/api/*": {
          origin: new origins.HttpOrigin(`${api.apiId}.execute-api.${this.region}.amazonaws.com`),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
      },
    });

    const zone = config.siteDomain?.hostedZone;
    if (zone) {
      const hostedZone = route53.HostedZone.fromHostedZoneAttributes(this, "Zone", { hostedZoneId: zone.id, zoneName: zone.name });
      const target = route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(distribution));
      new route53.ARecord(this, "SiteA", { zone: hostedZone, recordName: config.siteDomain!.name, target });
      new route53.AaaaRecord(this, "SiteAaaa", { zone: hostedZone, recordName: config.siteDomain!.name, target });
    }

    const siteUrl = config.siteDomain
      ? `https://${config.siteDomain.name}`
      : `https://${distribution.distributionDomainName}`;
    const origins_ = [siteUrl, ...config.extraOrigins];

    const client = new cognito.UserPoolClient(this, "WebClient", {
      userPool,
      userPoolClientName: `joseki-web-${config.stage}`,
      generateSecret: false,
      authFlows: {},
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL],
        callbackUrls: origins_.map((o) => `${o}/login/`),
        logoutUrls: origins_.map((o) => `${o}/`),
      },
      supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.COGNITO],
      idTokenValidity: Duration.hours(1),
      accessTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(365),
      preventUserExistenceErrors: true,
    });

    const authorizer = new HttpJwtAuthorizer(
      "CognitoJwt",
      `https://cognito-idp.${this.region}.amazonaws.com/${config.userPoolId}`,
      { jwtAudience: [client.userPoolClientId] },
    );
    const integration = new HttpLambdaIntegration("ApiIntegration", fn);
    for (const [method, p] of [
      [apigw.HttpMethod.GET, "/api/joseki"],
      [apigw.HttpMethod.PUT, "/api/joseki"],
      [apigw.HttpMethod.GET, "/api/scores"],
      [apigw.HttpMethod.POST, "/api/scores"],
    ] as const) {
      api.addRoutes({ path: p, methods: [method], integration, authorizer });
    }

    // Upload the web app plus the settings it reads at startup.
    if (props.webDist) {
      new s3deploy.BucketDeployment(this, "DeployWeb", {
        destinationBucket: siteBucket,
        sources: [
          s3deploy.Source.asset(props.webDist),
          s3deploy.Source.jsonData("config.json", {
            stage: config.stage,
            cognitoDomain: config.cognitoDomain,
            cognitoClientId: client.userPoolClientId,
          }),
        ],
        distribution,
        distributionPaths: ["/*"],
      });
    }

    new CfnOutput(this, "SiteUrl", { value: siteUrl });
    new CfnOutput(this, "CloudFrontDomain", { value: distribution.distributionDomainName });
    new CfnOutput(this, "CognitoClientId", { value: client.userPoolClientId });
    new CfnOutput(this, "TableName", { value: table.tableName });
  }
}
