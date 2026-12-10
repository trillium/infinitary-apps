/**
 * The signed policy answer the installed Claude client keeps beside a login
 * (`policy-limits.json.signature.json`), in the shape a client 2.1.x wrote
 * on a setup token: a JWS whose payload names the account in `sub` and the
 * organization in `aud`. The ids are made up; the header, claims and file
 * shape are the client's own. The certificate chain and signature are
 * placeholders, which nothing here verifies (the client already did).
 */
export function policyAnswerFile(
  ids: { account: string; organization: string },
  receivedAt = 1_796_854_791_124,
): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = {
    alg: "ES256",
    typ: "cc-signed-cache+jws",
    kid: "kid-for-tests-only",
    x5c: ["Y2VydGlmaWNhdGUtY2hhaW4tcGxhY2Vob2xkZXI="],
  };
  const claims = {
    v: 1,
    typ: "policy-limits",
    aud: ids.organization,
    sub: ids.account,
    ws: "00000000-0000-4000-8000-000000000000",
    plan: "consumer",
    iat: 1_796_854_790,
    exp: 1_796_941_190,
    sha: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
  };
  const signature = Buffer.alloc(64, 7).toString("base64url");
  return `${JSON.stringify({ jws: `${part(header)}.${part(claims)}.${signature}`, receivedAt })}\n`;
}

export const ACCOUNT_A = {
  account: "3b1f2c4d-5e6a-4f70-8a91-b2c3d4e5f607",
  organization: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
};
export const ACCOUNT_B = {
  account: "c0ffee00-1234-4abc-9def-0123456789ab",
  organization: "11111111-2222-4333-8444-555555555555",
};
