import { describe, expect, it } from "vitest";
import { identityOf } from "./homeCopyMac";

// FORK-159's part view-follows-home: "check that its code signature names the same signing
// identity as the running copy", and the replacing of this app only once it has quit.

// What `codesign -dvv` prints for a bundle signed with a local identity, as the fork's own
// builds are (docs/local-code-signing.md), and for an ad-hoc one.
const LOCAL = `Executable=/Applications/Infinitary.app/Contents/MacOS/Infinitary
Identifier=com.getinfinitary.infinitary
Format=app bundle with Mach-O thin (arm64)
Signature size=1810
Authority=Infinitary Local Code Signing
TeamIdentifier=not set
Sealed Resources version=2 rules=13 files=412`;
const ADHOC = `Identifier=com.getinfinitary.infinitary
Signature=adhoc
TeamIdentifier=not set`;
const DEVELOPER_ID = `Authority=Developer ID Application: Infinitary Labs (ABCDE12345)
Authority=Developer ID Certification Authority
Authority=Apple Root CA
TeamIdentifier=ABCDE12345`;

describe("the signing identity of a bundle", () => {
  it("is the chain of authorities codesign names, with the team when there is one", () => {
    expect(identityOf(LOCAL)).toBe("Infinitary Local Code Signing");
    expect(identityOf(DEVELOPER_ID)).toBe(
      "Developer ID Application: Infinitary Labs (ABCDE12345) > Developer ID Certification Authority > Apple Root CA > team ABCDE12345",
    );
    expect(identityOf(LOCAL)).not.toBe(identityOf(DEVELOPER_ID));
  });

  it("is none for an ad-hoc or unsigned bundle", () => {
    expect(identityOf(ADHOC)).toBeNull();
    expect(identityOf("")).toBeNull();
  });
});
