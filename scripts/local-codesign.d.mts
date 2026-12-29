/** The program that reads and edits keychains: /usr/bin/security, or a test's stand-in. */
export declare function securityBin(): string;
/** Where the desktop's signing material lives; `keychain` is the path it takes on the user search list. */
export declare function localCodesignPaths(dir?: string): {
  dir: string;
  certificate: string;
  bundle: string;
  keychain: string;
  secret: string;
  requirement: string;
};
/** The paths in what `security list-keychains -d user` prints. */
export declare function parseKeychainSearchList(output: string): string[];
/**
 * Takes the desktop's signing keychain off the user search list, unless a live signing step still needs it there.
 * Answers whether it was taken off. `once: false` reads the list again after an earlier drop.
 */
export declare function dropLocalKeychainFromSearchList(options?: { log?: (message: string) => void; once?: boolean }): boolean;
